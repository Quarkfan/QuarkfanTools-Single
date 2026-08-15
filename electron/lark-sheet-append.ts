export interface SheetAppendTarget {
  sheetId: string;
  headers: string[];
  rows: string[][];
}

export interface SheetRow {
  row_number: number;
  values: Record<string, unknown>;
}

export interface SheetAppendPlan extends SheetAppendTarget {
  startCell: string;
  range: string;
  csv: string;
  startRow: number;
  endRow: number;
  columns: string[];
}

export interface SheetAppendWriteResult {
  sheetId: string;
  range: string;
  rowCount: number;
  response: unknown;
}

export interface SheetAppendTransactionResult {
  status: "success" | "partial";
  writes: SheetAppendWriteResult[];
  failedTarget?: { sheetId: string; message: string };
}

export interface SheetAppendAdapter {
  read(sheetId: string, range: string): Promise<unknown>;
  dryRun(plan: SheetAppendPlan): Promise<void>;
  write(plan: SheetAppendPlan): Promise<unknown>;
  verify(plan: SheetAppendPlan): Promise<unknown>;
}

export function buildSheetAppendPlan(target: SheetAppendTarget, response: unknown): SheetAppendPlan {
  const sheetId = target.sheetId.trim();
  if (!sheetId || target.headers.length === 0 || target.rows.length === 0) {
    throw new Error("电子表格追加配置不完整");
  }
  if (new Set(target.headers.map((item) => item.trim())).size !== target.headers.length) {
    throw new Error(`工作表 ${sheetId} 的配置表头存在重复项`);
  }
  if (target.rows.some((row) => row.length !== target.headers.length)) {
    throw new Error(`工作表 ${sheetId} 的写入行列数与配置表头不一致`);
  }
  const partial = findPartialRead(response);
  if (partial) {
    throw new Error(`工作表 ${sheetId} 未读取完整，拒绝追加；请缩小数据量或调整读取范围`);
  }
  const rows = findSheetRows(response);
  const header = rows.find((row) => row.row_number === 1)?.values ?? {};
  const columnByHeader = new Map(
    Object.entries(header)
      .map(([column, value]) => [String(value ?? "").trim(), column.toUpperCase()] as const)
      .filter(([name]) => Boolean(name))
  );
  const columns = target.headers.map((name) => columnByHeader.get(name.trim()));
  const missing = target.headers.filter((_name, index) => !columns[index]);
  if (missing.length > 0) {
    throw new Error(`工作表 ${sheetId} 表头不匹配，缺少：${missing.join("、")}`);
  }
  const resolvedColumns = columns as string[];
  const numbers = resolvedColumns.map(sheetColumnNumber);
  if (numbers.some((number, index) => index > 0 && number !== numbers[index - 1] + 1)) {
    throw new Error(`工作表 ${sheetId} 的签到字段必须按配置顺序连续排列`);
  }
  for (const row of target.rows) {
    for (const value of row) {
      if (/^\s*=/.test(value)) throw new Error(`工作表 ${sheetId} 的写入值不能以等号开头`);
    }
  }
  const lastRow = rows.reduce((max, row) => {
    const hasValue = Object.values(row.values).some((value) => String(value ?? "").trim());
    return hasValue ? Math.max(max, row.row_number) : max;
  }, 1);
  const startRow = lastRow + 1;
  const endRow = startRow + target.rows.length - 1;
  const startColumn = resolvedColumns[0];
  const endColumn = resolvedColumns[resolvedColumns.length - 1];
  return {
    ...target,
    sheetId,
    startCell: `${startColumn}${startRow}`,
    range: `${startColumn}${startRow}:${endColumn}${endRow}`,
    csv: target.rows.map((row) => row.map(csvCell).join(",")).join("\n"),
    startRow,
    endRow,
    columns: resolvedColumns
  };
}

export async function appendSheetRowsTransaction(
  targets: SheetAppendTarget[],
  adapter: SheetAppendAdapter
): Promise<SheetAppendTransactionResult> {
  if (targets.length === 0 || targets.length > 2) {
    throw new Error("电子表格追加目标必须是 1-2 个工作表");
  }
  const plans: SheetAppendPlan[] = [];
  for (const target of targets) {
    plans.push(buildSheetAppendPlan(target, await adapter.read(target.sheetId, "A1:ZZ5000")));
  }
  for (const plan of plans) await adapter.dryRun(plan);

  const writes: SheetAppendWriteResult[] = [];
  for (const plan of plans) {
    try {
      const response = await adapter.write(plan);
      assertSheetAppendVerified(plan, await adapter.verify(plan));
      writes.push({ sheetId: plan.sheetId, range: plan.range, rowCount: plan.rows.length, response });
    } catch (error) {
      if (writes.length === 0) throw error;
      return {
        status: "partial",
        writes,
        failedTarget: {
          sheetId: plan.sheetId,
          message: error instanceof Error ? error.message : String(error)
        }
      };
    }
  }
  return { status: "success", writes };
}

export function assertSheetAppendVerified(plan: SheetAppendPlan, response: unknown): void {
  const rows = findSheetRows(response)
    .filter((row) => row.row_number >= plan.startRow && row.row_number <= plan.endRow)
    .sort((left, right) => left.row_number - right.row_number);
  if (rows.length !== plan.rows.length) {
    throw new Error(`工作表 ${plan.sheetId} 写入回读数量不一致`);
  }
  for (let rowIndex = 0; rowIndex < plan.rows.length; rowIndex += 1) {
    for (let columnIndex = 0; columnIndex < plan.columns.length; columnIndex += 1) {
      const actual = normalizeCell(rows[rowIndex].values[plan.columns[columnIndex]]);
      const expected = normalizeCell(plan.rows[rowIndex][columnIndex]);
      if (actual !== expected) {
        throw new Error(`工作表 ${plan.sheetId} 写入回读不一致：${plan.columns[columnIndex]}${plan.startRow + rowIndex}`);
      }
    }
  }
}

export function findSheetRows(value: unknown): SheetRow[] {
  if (!value || typeof value !== "object") return [];
  if (Array.isArray(value)) return value.flatMap(findSheetRows);
  const record = value as Record<string, unknown>;
  if (Array.isArray(record.rows)) {
    return record.rows.filter((row): row is SheetRow => Boolean(
      row
      && typeof row === "object"
      && typeof (row as Record<string, unknown>).row_number === "number"
      && (row as Record<string, unknown>).values
      && typeof (row as Record<string, unknown>).values === "object"
    ));
  }
  if (typeof record.annotated_csv === "string" && Array.isArray(record.col_indices)) {
    return parseAnnotatedCsv(
      record.annotated_csv,
      record.col_indices.map(String),
      Array.isArray(record.row_indices) ? record.row_indices.map(Number) : []
    );
  }
  return Object.values(record).flatMap(findSheetRows);
}

export function parseAnnotatedCsv(csv: string, columns: string[], rowIndices: number[] = []): SheetRow[] {
  const records = splitCsvRecords(csv);
  return records.flatMap<SheetRow>((record, index) => {
    const prefix = record.match(/^\[row=(\d+)\]\s?/);
    const rowNumber = prefix ? Number(prefix[1]) : rowIndices[index];
    if (!Number.isInteger(rowNumber)) return [];
    const values = parseCsvRecord(prefix ? record.slice(prefix[0].length) : record);
    return [{
      row_number: rowNumber,
      values: Object.fromEntries(columns.map((column, columnIndex) => [column.toUpperCase(), values[columnIndex] ?? ""]))
    }];
  });
}

function findPartialRead(value: unknown): unknown {
  if (!value || typeof value !== "object") return null;
  if (Array.isArray(value)) return value.map(findPartialRead).find(Boolean) ?? null;
  const record = value as Record<string, unknown>;
  if (record.data_not_fully_read || record.has_more === true || record.truncated === true) return record;
  return Object.values(record).map(findPartialRead).find(Boolean) ?? null;
}

export function isSheetReadPartial(value: unknown): boolean {
  return Boolean(findPartialRead(value));
}

function csvCell(value: string): string {
  return /[",\n\r]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

function splitCsvRecords(csv: string): string[] {
  const result: string[] = [];
  let current = "";
  let quoted = false;
  for (let index = 0; index < csv.length; index += 1) {
    const char = csv[index];
    if (char === '"') {
      if (quoted && csv[index + 1] === '"') {
        current += '""';
        index += 1;
        continue;
      }
      quoted = !quoted;
      current += char;
      continue;
    }
    if ((char === "\n" || char === "\r") && !quoted) {
      if (char === "\r" && csv[index + 1] === "\n") index += 1;
      if (current.length > 0) result.push(current);
      current = "";
      continue;
    }
    current += char;
  }
  if (current.length > 0) result.push(current);
  return result;
}

function parseCsvRecord(record: string): string[] {
  const result: string[] = [];
  let current = "";
  let quoted = false;
  for (let index = 0; index < record.length; index += 1) {
    const char = record[index];
    if (char === '"') {
      if (quoted && record[index + 1] === '"') {
        current += '"';
        index += 1;
      } else {
        quoted = !quoted;
      }
    } else if (char === "," && !quoted) {
      result.push(current);
      current = "";
    } else {
      current += char;
    }
  }
  result.push(current);
  return result;
}

function sheetColumnNumber(column: string): number {
  return column.split("").reduce((value, char) => value * 26 + char.charCodeAt(0) - 64, 0);
}

function normalizeCell(value: unknown): string {
  return String(value ?? "").replace(/^'/, "").trim();
}
