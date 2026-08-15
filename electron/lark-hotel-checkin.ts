import type { SheetRow } from "./lark-sheet-append.js";

export interface HotelCheckinGuestInput {
  idNumber: string;
  roomNumber: string;
}

export interface HotelCheckinSheetConfig {
  registration: {
    sheetId: string;
    range: string;
    nameColumn: string;
    statusColumn: string;
    idColumn: string;
    sizeColumn: string;
  };
  room: {
    sheetId: string;
    range: string;
    guest1NameColumn: string;
    guest1StatusColumn: string;
    guest1IdColumn: string;
    guest2NameColumn: string;
    guest2StatusColumn: string;
    guest2IdColumn: string;
    actualRoomColumn: string;
  };
  statusValue: string;
}

export interface HotelCheckinOperation {
  sheetId: string;
  range: string;
  value: string;
  previousValue: string;
  purpose: "registration-status" | "room-status" | "actual-room";
}

export interface HotelCheckinGuestResult {
  name: string;
  roomNumber: string;
  clothingSize: string;
  registrationRow: number;
  roomRow: number;
  roomPosition: 1 | 2;
}

export interface HotelCheckinPlan {
  guests: HotelCheckinGuestResult[];
  operations: HotelCheckinOperation[];
}

export function buildHotelCheckinPlan(
  config: HotelCheckinSheetConfig,
  guests: HotelCheckinGuestInput[],
  registrationRows: SheetRow[],
  roomRows: SheetRow[]
): HotelCheckinPlan {
  validateConfig(config);
  if (guests.length === 0) throw new Error("签到同步缺少入住人");
  const normalizedGuests = guests.map((guest) => ({
    idNumber: normalizeId(guest.idNumber),
    roomNumber: guest.roomNumber.trim()
  }));
  if (normalizedGuests.some((guest) => !isValidId(guest.idNumber) || !guest.roomNumber || /^\s*=/.test(guest.roomNumber))) {
    throw new Error("签到同步包含无效身份证号或空房号");
  }
  if (new Set(normalizedGuests.map((guest) => guest.idNumber)).size !== normalizedGuests.length) {
    throw new Error("同一签到批次包含重复身份证号");
  }

  const results: HotelCheckinGuestResult[] = [];
  const operations = new Map<string, HotelCheckinOperation>();
  for (const guest of normalizedGuests) {
    const registrationMatches = registrationRows.filter((row) => idsInCell(cell(row, config.registration.idColumn)).includes(guest.idNumber));
    if (registrationMatches.length !== 1) {
      const readableIds = registrationRows.flatMap((row) => idsInCell(cell(row, config.registration.idColumn))).length;
      const detail = `证件尾号 ${maskId(guest.idNumber)}；读取 ${config.registration.range} / ${config.registration.idColumn} 列 ${registrationRows.length} 行，可解析证件 ${readableIds} 条`;
      throw new Error(registrationMatches.length === 0 ? `报名人员表未找到对应证件（${detail}）` : `报名人员表存在重复证件记录（${detail}）`);
    }
    const registration = registrationMatches[0];
    const name = cleanName(cell(registration, config.registration.nameColumn));
    if (!name) throw new Error("报名人员表匹配行缺少姓名");

    const roomMatches = findRoomMatches(config, roomRows, guest.idNumber, name);
    if (roomMatches.length !== 1) {
      throw new Error(roomMatches.length === 0 ? `入住分房信息未找到 ${name} 的唯一床位` : `入住分房信息存在 ${name} 的多个床位匹配`);
    }
    const roomMatch = roomMatches[0];
    const existingRoom = cell(roomMatch.row, config.room.actualRoomColumn).trim();
    if (existingRoom && normalizeRoom(existingRoom) !== normalizeRoom(guest.roomNumber)) {
      throw new Error(`${name} 所在分房行已有房号 ${existingRoom}，与识别结果冲突`);
    }
    addOperation(operations, {
      sheetId: config.registration.sheetId,
      range: `${config.registration.statusColumn}${registration.row_number}`,
      value: config.statusValue,
      previousValue: cell(registration, config.registration.statusColumn),
      purpose: "registration-status"
    });
    addOperation(operations, {
      sheetId: config.room.sheetId,
      range: `${roomMatch.statusColumn}${roomMatch.row.row_number}`,
      value: config.statusValue,
      previousValue: cell(roomMatch.row, roomMatch.statusColumn),
      purpose: "room-status"
    });
    addOperation(operations, {
      sheetId: config.room.sheetId,
      range: `${config.room.actualRoomColumn}${roomMatch.row.row_number}`,
      value: guest.roomNumber,
      previousValue: existingRoom,
      purpose: "actual-room"
    });
    results.push({
      name,
      roomNumber: guest.roomNumber,
      clothingSize: cell(registration, config.registration.sizeColumn).trim() || "没有",
      registrationRow: registration.row_number,
      roomRow: roomMatch.row.row_number,
      roomPosition: roomMatch.position
    });
  }
  return { guests: results, operations: [...operations.values()].filter((item) => normalizeComparable(item.previousValue) !== normalizeComparable(item.value)) };
}

function validateConfig(config: HotelCheckinSheetConfig): void {
  const sheetIds = [config.registration.sheetId, config.room.sheetId];
  const ranges = [config.registration.range, config.room.range];
  const columns = [
    config.registration.nameColumn,
    config.registration.statusColumn,
    config.registration.idColumn,
    config.registration.sizeColumn,
    config.room.guest1NameColumn,
    config.room.guest1StatusColumn,
    config.room.guest1IdColumn,
    config.room.guest2NameColumn,
    config.room.guest2StatusColumn,
    config.room.guest2IdColumn,
    config.room.actualRoomColumn
  ];
  if (sheetIds.some((value) => !/^[a-zA-Z0-9_-]{1,80}$/.test(value))) throw new Error("签到 Sheet ID 配置无效");
  if (ranges.some((value) => !/^[A-Z]{1,3}\d+:[A-Z]{1,3}\d+$/.test(value))) throw new Error("签到读取范围配置无效");
  if (columns.some((value) => !/^[A-Z]{1,3}$/.test(value))) throw new Error("签到列映射配置无效");
  if (!config.statusValue.trim() || /^\s*=/.test(config.statusValue)) throw new Error("签到状态值配置无效");
  if (!columnsWithinRange(config.registration.range, [config.registration.nameColumn, config.registration.statusColumn, config.registration.idColumn, config.registration.sizeColumn])) {
    throw new Error("报名人员列映射超出读取范围");
  }
  if (!columnsWithinRange(config.room.range, [config.room.guest1NameColumn, config.room.guest1StatusColumn, config.room.guest1IdColumn, config.room.guest2NameColumn, config.room.guest2StatusColumn, config.room.guest2IdColumn, config.room.actualRoomColumn])) {
    throw new Error("入住分房列映射超出读取范围");
  }
}

function columnsWithinRange(range: string, columns: string[]): boolean {
  const match = range.match(/^([A-Z]+)\d+:([A-Z]+)\d+$/);
  if (!match) return false;
  const start = columnNumber(match[1]);
  const end = columnNumber(match[2]);
  return columns.every((column) => columnNumber(column) >= start && columnNumber(column) <= end);
}

function columnNumber(column: string): number {
  return column.split("").reduce((value, char) => value * 26 + char.charCodeAt(0) - 64, 0);
}

export function hotelCheckinBatchOperations(plan: HotelCheckinPlan): Array<{ shortcut: string; input: Record<string, unknown> }> {
  return plan.operations.map((operation) => ({
    shortcut: "+cells-set",
    input: {
      sheet_id: operation.sheetId,
      range: `${operation.range}:${operation.range}`,
      cells: [[{ value: operation.value }]]
    }
  }));
}

export function assertHotelCheckinVerified(plan: HotelCheckinPlan, values: Map<string, string>): void {
  for (const operation of plan.operations) {
    const key = `${operation.sheetId}:${operation.range}`;
    if (normalizeComparable(values.get(key) ?? "") !== normalizeComparable(operation.value)) {
      throw new Error(`签到写入回读不一致：${key}`);
    }
  }
}

function findRoomMatches(config: HotelCheckinSheetConfig, rows: SheetRow[], idNumber: string, name: string): Array<{ row: SheetRow; position: 1 | 2; statusColumn: string }> {
  const exact: Array<{ row: SheetRow; position: 1 | 2; statusColumn: string }> = [];
  for (const row of rows) {
    if (idsInCell(cell(row, config.room.guest1IdColumn)).includes(idNumber)) exact.push({ row, position: 1, statusColumn: config.room.guest1StatusColumn });
    if (idsInCell(cell(row, config.room.guest2IdColumn)).includes(idNumber)) exact.push({ row, position: 2, statusColumn: config.room.guest2StatusColumn });
  }
  if (exact.length > 0) return exact;

  const fallback: Array<{ row: SheetRow; position: 1 | 2; statusColumn: string }> = [];
  for (const row of rows) {
    if (!cell(row, config.room.guest1IdColumn).trim() && namesInCell(cell(row, config.room.guest1NameColumn)).includes(cleanName(name))) {
      fallback.push({ row, position: 1, statusColumn: config.room.guest1StatusColumn });
    }
    if (!cell(row, config.room.guest2IdColumn).trim() && namesInCell(cell(row, config.room.guest2NameColumn)).includes(cleanName(name))) {
      fallback.push({ row, position: 2, statusColumn: config.room.guest2StatusColumn });
    }
  }
  return fallback;
}

function addOperation(target: Map<string, HotelCheckinOperation>, operation: HotelCheckinOperation): void {
  const key = `${operation.sheetId}:${operation.range}`;
  const existing = target.get(key);
  if (existing && normalizeComparable(existing.value) !== normalizeComparable(operation.value)) {
    throw new Error(`同一批签到对 ${key} 产生冲突写入`);
  }
  target.set(key, operation);
}

function cell(row: SheetRow, column: string): string {
  return String(row.values[column.toUpperCase()] ?? "");
}

function idsInCell(value: string): string[] {
  const normalized = normalizeIdCharacters(value);
  const matches = [
    ...normalized.matchAll(/(?<!\d)(?:\d[\s-]*){17}[\dX](?!\d)/g),
    ...normalized.matchAll(/(?<!\d)(?:\d[\s-]*){15}(?![\dX])/g)
  ];
  return [...new Set(matches.map((match) => normalizeId(match[0])).filter(isValidId))];
}

function namesInCell(value: string): string[] {
  return value.split(/[\/／、,，;；\n]+/).map(cleanName).filter(Boolean);
}

function cleanName(value: string): string {
  return value.replace(/[（(][^）)]*[）)]/g, "").replace(/\s+/g, "").trim();
}

function normalizeId(value: string): string {
  return normalizeIdCharacters(value).replace(/[\s-]+/g, "");
}

function normalizeIdCharacters(value: string): string {
  return value
    .replace(/[０-９]/g, (character) => String.fromCharCode(character.charCodeAt(0) - 0xfee0))
    .replace(/[ｘＸ]/g, "X")
    .replace(/[\u200B-\u200D\u2060\uFEFF]/g, "")
    .toUpperCase();
}

function maskId(value: string): string {
  const normalized = normalizeId(value);
  return normalized.length >= 4 ? `****${normalized.slice(-4)}` : "****";
}

function isValidId(value: string): boolean {
  return /^(?:\d{15}|\d{17}[\dX])$/.test(value);
}

function normalizeRoom(value: string): string {
  return value.replace(/\s+/g, "").toUpperCase();
}

function normalizeComparable(value: string): string {
  return value.trim();
}
