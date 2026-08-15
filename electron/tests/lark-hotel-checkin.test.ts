import assert from "node:assert/strict";
import test from "node:test";
import { assertHotelCheckinVerified, buildHotelCheckinPlan, hotelCheckinBatchOperations, type HotelCheckinSheetConfig } from "../lark-hotel-checkin.js";

const config: HotelCheckinSheetConfig = {
  registration: { sheetId: "b2db95", range: "A2:O80", nameColumn: "A", statusColumn: "B", idColumn: "G", sizeColumn: "O" },
  room: { sheetId: "mODdYl", range: "A1:N50", guest1NameColumn: "B", guest1StatusColumn: "C", guest1IdColumn: "F", guest2NameColumn: "G", guest2StatusColumn: "H", guest2IdColumn: "K", actualRoomColumn: "N" },
  statusValue: "已签到"
};

const registrationRows = [
  { row_number: 2, values: { A: "张三", B: "", G: "110101199001011234", O: "L" } },
  { row_number: 3, values: { A: "李四", B: "", G: "11010119900101123X", O: "" } }
];
const roomRows = [
  { row_number: 5, values: { B: "张三", C: "", F: "110101199001011234", G: "李四（家属）", H: "", K: "11010119900101123X", N: "" } }
];

test("matches two guests, preserves clothing size, and emits three unique cell types", () => {
  const plan = buildHotelCheckinPlan(config, [
    { idNumber: "110101199001011234", roomNumber: "308" },
    { idNumber: "11010119900101123x", roomNumber: "308" }
  ], registrationRows, roomRows);
  assert.deepEqual(plan.guests.map((guest) => [guest.name, guest.clothingSize, guest.roomPosition]), [
    ["张三", "L", 1],
    ["李四", "没有", 2]
  ]);
  assert.equal(plan.operations.length, 5);
  assert.equal(plan.operations.filter((item) => item.purpose === "actual-room").length, 1);
  const batch = hotelCheckinBatchOperations(plan);
  assert.equal(batch.length, 5);
  assert.deepEqual(batch[0].input.cells, [[{ value: "已签到" }]]);
});

test("rejects room conflicts before producing any write", () => {
  const conflicting = [{ ...roomRows[0], values: { ...roomRows[0].values, N: "309" } }];
  assert.throws(() => buildHotelCheckinPlan(config, [{ idNumber: "110101199001011234", roomNumber: "308" }], registrationRows, conflicting), /冲突/);
});

test("falls back to an exact normalized name only when the room ID cell is empty", () => {
  const fallbackRows = [{ row_number: 7, values: { B: "张三（随行）/王五", C: "", F: "", N: "" } }];
  const plan = buildHotelCheckinPlan(config, [{ idNumber: "110101199001011234", roomNumber: "308" }], registrationRows, fallbackRows);
  assert.equal(plan.guests[0].roomRow, 7);
});

test("already matching status and room values are idempotent", () => {
  const registration = [{ ...registrationRows[0], values: { ...registrationRows[0].values, B: "已签到" } }];
  const rooms = [{ ...roomRows[0], values: { ...roomRows[0].values, C: "已签到", N: "308" } }];
  const plan = buildHotelCheckinPlan(config, [{ idNumber: "110101199001011234", roomNumber: "308" }], registration, rooms);
  assert.equal(plan.operations.length, 0);
});

test("verifies every changed target cell", () => {
  const plan = buildHotelCheckinPlan(config, [{ idNumber: "110101199001011234", roomNumber: "308" }], registrationRows, roomRows);
  const values = new Map(plan.operations.map((item) => [`${item.sheetId}:${item.range}`, item.value]));
  assert.doesNotThrow(() => assertHotelCheckinVerified(plan, values));
  values.set("b2db95:B2", "未签到");
  assert.throws(() => assertHotelCheckinVerified(plan, values), /回读不一致/);
});

test("rejects mappings outside the configured read range", () => {
  assert.throws(() => buildHotelCheckinPlan({
    ...config,
    registration: { ...config.registration, sizeColumn: "P" }
  }, [{ idNumber: "110101199001011234", roomNumber: "308" }], registrationRows, roomRows), /超出读取范围/);
});

test("matches formatted and full-width IDs returned by the registration sheet", () => {
  const formattedRegistration = [
    { row_number: 2, values: { A: "张三", B: "", G: "110101 19900101 1234", O: "L" } },
    { row_number: 3, values: { A: "李四", B: "", G: "１１０１０１１９９００１０１１２３Ｘ", O: "" } }
  ];
  const plan = buildHotelCheckinPlan(config, [
    { idNumber: "110101199001011234", roomNumber: "308" },
    { idNumber: "11010119900101123X", roomNumber: "308" }
  ], formattedRegistration, roomRows);
  assert.deepEqual(plan.guests.map((guest) => guest.name), ["张三", "李四"]);
});

test("reports masked registration match diagnostics", () => {
  assert.throws(
    () => buildHotelCheckinPlan(config, [{ idNumber: "110101199001019999", roomNumber: "308" }], registrationRows, roomRows),
    /证件尾号 \*\*\*\*9999；读取 A2:O80 \/ G 列 2 行，可解析证件 2 条/
  );
});
