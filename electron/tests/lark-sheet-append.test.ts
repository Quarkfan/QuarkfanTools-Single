import assert from "node:assert/strict";
import test from "node:test";
import { appendSheetRowsTransaction, assertSheetAppendVerified, buildSheetAppendPlan, parseAnnotatedCsv, type SheetAppendAdapter, type SheetAppendPlan } from "../lark-sheet-append.js";

const sheetRead = (sheetId: string) => ({
  data: {
    current_region: "A1:E2",
    rows: [
      { row_number: 1, values: { A: "姓名", B: "证件号码", C: "房间号", D: "签到状态", E: "来源消息" } },
      { row_number: 2, values: { A: `${sheetId}-existing`, B: "'110101199001011234", C: "101", D: "已签到", E: "old" } }
    ]
  }
});

const targets = ["b2db95", "mODdYl"].map((sheetId) => ({
  sheetId,
  headers: ["姓名", "证件号码", "房间号", "签到状态", "来源消息"],
  rows: [
    ["张三", "'110101199001011234", "308", "待核验", "om_1"],
    ["李四", "'11010119900101123X", "308", "待核验", "om_1"]
  ]
}));

test("builds a multi-row append plan from real header columns", () => {
  const plan = buildSheetAppendPlan(targets[0], sheetRead("b2db95"));
  assert.equal(plan.startCell, "A3");
  assert.equal(plan.range, "A3:E4");
  assert.match(plan.csv, /张三/);
  assert.equal(plan.csv.split("\n").length, 2);
});

test("parses legacy annotated CSV including quoted commas and newlines", () => {
  assert.deepEqual(parseAnnotatedCsv('[row=1] 姓名,备注\n[row=2] 张三,"含逗号,和\n换行"', ["A", "B"]), [
    { row_number: 1, values: { A: "姓名", B: "备注" } },
    { row_number: 2, values: { A: "张三", B: "含逗号,和\n换行" } }
  ]);
});

test("preflights every sheet before writing and writes in fixed order", async () => {
  const events: string[] = [];
  const plans = new Map<string, SheetAppendPlan>();
  const adapter: SheetAppendAdapter = {
    read: async (sheetId) => { events.push(`read:${sheetId}`); return sheetRead(sheetId); },
    dryRun: async (plan) => { events.push(`dry:${plan.sheetId}`); plans.set(plan.sheetId, plan); },
    write: async (plan) => { events.push(`write:${plan.sheetId}`); return { ok: true }; },
    verify: async (plan) => {
      events.push(`verify:${plan.sheetId}`);
      return verificationResponse(plan);
    }
  };
  const result = await appendSheetRowsTransaction(targets, adapter);
  assert.equal(result.status, "success");
  assert.deepEqual(events, [
    "read:b2db95", "read:mODdYl",
    "dry:b2db95", "dry:mODdYl",
    "write:b2db95", "verify:b2db95",
    "write:mODdYl", "verify:mODdYl"
  ]);
});

test("a second-sheet failure returns a partial result for compensation", async () => {
  const result = await appendSheetRowsTransaction(targets, {
    read: async (sheetId) => sheetRead(sheetId),
    dryRun: async () => undefined,
    write: async (plan) => {
      if (plan.sheetId === "mODdYl") throw new Error("permission denied");
      return { ok: true };
    },
    verify: async (plan) => verificationResponse(plan)
  });
  assert.equal(result.status, "partial");
  assert.equal(result.writes.length, 1);
  assert.equal(result.failedTarget?.sheetId, "mODdYl");
});

test("header mismatch blocks all dry-runs and writes", async () => {
  let writeCount = 0;
  await assert.rejects(() => appendSheetRowsTransaction(targets, {
    read: async (sheetId) => sheetId === "mODdYl" ? { data: { rows: [{ row_number: 1, values: { A: "错误表头" } }] } } : sheetRead(sheetId),
    dryRun: async () => { writeCount += 1; },
    write: async () => { writeCount += 1; return {}; },
    verify: async () => ({})
  }), /表头不匹配/);
  assert.equal(writeCount, 0);
});

test("verification accepts a leading apostrophe used to preserve ID text", () => {
  const plan = buildSheetAppendPlan(targets[0], sheetRead("b2db95"));
  assert.doesNotThrow(() => assertSheetAppendVerified(plan, verificationResponse(plan, false)));
});

function verificationResponse(plan: SheetAppendPlan, preserveApostrophe = true): unknown {
  return {
    data: {
      rows: plan.rows.map((row, rowIndex) => ({
        row_number: plan.startRow + rowIndex,
        values: Object.fromEntries(plan.columns.map((column, columnIndex) => [
          column,
          preserveApostrophe ? row[columnIndex] : row[columnIndex].replace(/^'/, "")
        ]))
      }))
    }
  };
}
