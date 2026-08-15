import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";

test("hotel check-in classifies each image once, requests two-sheet sync, and records idempotency", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "qft-hotel-checkin-"));
  const appDir = path.join(root, "app");
  const workspace = path.join(root, "workspace");
  await cp(path.join(process.cwd(), "builtin-apps", "hotel-checkin"), appDir, { recursive: true });
  const manifestPath = path.join(appDir, "app.json");
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  manifest.hotelCheckin.writeEnabled = true;
  await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
  const resource = { key: "img_1", type: "image", path: "input/hash.jpg", sha256: "a".repeat(64), sourceMessageId: "om_photo" };
  const basePayload = {
    input: "/checkin",
    context: { messageId: "om_test", workspace, resources: [resource] }
  };

  try {
    const first = await runApp(appDir, basePayload);
    assert.equal(first.visionContinuation?.state?.pendingHash, resource.sha256);
    assert.match(first.visionRequest?.prompt ?? "", /id_front/);

    const afterVision = await runApp(appDir, {
      ...basePayload,
      context: {
        ...basePayload.context,
        visionResult: JSON.stringify({
          imageType: "mixed",
          guests: [{ idNumber: "110101199001011234", confidence: 0.98 }],
          roomNumbers: ["308"],
          confidence: 0.98,
          needsManualReview: false,
          reasons: []
        }),
        modelState: first.visionContinuation.state
      }
    });
    assert.equal(afterVision.visionRequest, undefined);
    assert.ok(afterVision.textRequest);

    const normalized = await runApp(appDir, {
      ...basePayload,
      context: {
        ...basePayload.context,
        modelResult: JSON.stringify({
          guests: [
            { idNumber: "110101199001011234", roomNumber: "308", confidence: 0.98 },
            { idNumber: "11010119900101123X", roomNumber: "308", confidence: 0.96 }
          ],
          needsManualReview: false,
          reasons: ["身份证正面清晰可辨，号码逐位识别明确", "手写房号字迹清晰"]
        }),
        modelState: afterVision.modelContinuation.state
      }
    });
    assert.equal(normalized.visionRequest, undefined);
    assert.equal(normalized.textRequest, undefined);
    assert.equal(normalized.larkSheetRequest.operation, "hotel-checkin-sync");
    assert.equal(normalized.larkSheetRequest.guests.length, 2);
    assert.equal(normalized.larkSheetRequest.hotelCheckinConfig.registration.idColumn, "G");

    const completed = await runApp(appDir, {
      ...basePayload,
      context: {
        ...basePayload.context,
        modelState: normalized.larkSheetContinuation.state,
        larkWriteResult: {
          status: "success",
          guests: [
            { name: "张三", roomNumber: "308", clothingSize: "L" },
            { name: "李四", roomNumber: "308", clothingSize: "没有" }
          ],
          writes: [{ sheetId: "b2db95", range: "B2" }]
        }
      }
    });
    assert.match(completed.reply, /签到成功/);
    assert.match(completed.reply, /衣服尺码：没有/);

    const duplicate = await runApp(appDir, basePayload);
    assert.match(duplicate.reply, /签到状态已存在/);
    assert.equal(duplicate.visionRequest, undefined);
    assert.equal(duplicate.larkSheetRequest, undefined);

    const consumed = await runApp(appDir, {
      ...basePayload,
      context: { ...basePayload.context, messageId: "om_next" }
    });
    assert.match(consumed.reply, /都已处理/);
    assert.equal(consumed.visionRequest, undefined);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("hotel check-in merges every unconsumed batch and resolves numeric room letter ambiguity", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "qft-hotel-checkin-batches-"));
  const appDir = path.join(root, "app");
  const workspace = path.join(root, "workspace");
  await cp(path.join(process.cwd(), "builtin-apps", "hotel-checkin"), appDir, { recursive: true });
  const manifestPath = path.join(appDir, "app.json");
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  manifest.hotelCheckin.writeEnabled = true;
  await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
  const idImage = { key: "img_id", type: "image", path: "input/id.jpg", sha256: "b".repeat(64), sourceMessageId: "om_id", sourceCreatedAt: "2026-08-15T06:55:00Z" };
  const roomImage = { key: "img_room", type: "image", path: "input/room.jpg", sha256: "c".repeat(64), sourceMessageId: "om_room", sourceCreatedAt: "2026-08-15T06:56:00Z" };
  const basePayload = {
    input: "/check",
    context: { messageId: "om_check", workspace, resources: [roomImage, idImage] }
  };

  try {
    const first = await runApp(appDir, basePayload);
    assert.equal(first.visionContinuation.state.pendingHash, roomImage.sha256);
    const afterRoom = await runApp(appDir, {
      ...basePayload,
      context: {
        ...basePayload.context,
        visionResult: JSON.stringify({
          imageType: "room_note",
          guests: [],
          roomNumbers: ["885P"],
          confidence: 0.92,
          needsManualReview: true,
          reasons: ["手写房号末位字符形状模糊，可能为9或P，需人工确认"]
        }),
        modelState: first.visionContinuation.state
      }
    });
    assert.equal(afterRoom.visionContinuation.state.pendingHash, idImage.sha256);

    const afterId = await runApp(appDir, {
      ...basePayload,
      context: {
        ...basePayload.context,
        visionResult: JSON.stringify({
          imageType: "id_front",
          guests: [{ idNumber: "110101199001011234", confidence: 0.97 }],
          roomNumbers: [],
          confidence: 0.97,
          needsManualReview: false,
          reasons: []
        }),
        modelState: afterRoom.visionContinuation.state
      }
    });
    assert.ok(afterId.textRequest);
    assert.match(afterId.textRequest.prompt, /om_room/);
    assert.match(afterId.textRequest.prompt, /om_id/);

    const normalized = await runApp(appDir, {
      ...basePayload,
      context: {
        ...basePayload.context,
        modelResult: JSON.stringify({
          guests: [{ idNumber: "110101199001011234", roomNumber: "885P", confidence: 0.92 }],
          needsManualReview: true,
          reasons: ["手写房号末位字符形状模糊，可能为9或P，需人工确认"]
        }),
        modelState: afterId.modelContinuation.state
      }
    });
    assert.equal(normalized.larkSheetRequest.operation, "hotel-checkin-sync");
    assert.deepEqual(normalized.larkSheetRequest.guests, [{ idNumber: "110101199001011234", roomNumber: "8859" }]);
    assert.deepEqual(normalized.larkSheetContinuation.state.selectedHashes.sort(), [idImage.sha256, roomImage.sha256].sort());
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

function runApp(appDir: string, payload: unknown): Promise<any> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(appDir, "index.js")], {
      env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
      stdio: ["pipe", "pipe", "pipe"]
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => { stdout += String(chunk); });
    child.stderr.on("data", (chunk) => { stderr += String(chunk); });
    child.on("exit", (code) => {
      if (code !== 0) reject(new Error(stderr || `app exited ${code}`));
      else resolve(JSON.parse(stdout));
    });
    child.stdin.end(JSON.stringify(payload));
  });
}
