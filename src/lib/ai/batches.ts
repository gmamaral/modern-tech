import type { ColumnInfo, ColumnType } from "../csv/infer";
import type { Table } from "../csv/sanitize-structural";
import { foldKey } from "../csv/detect";
import { LIMITS } from "../limits";
import type { Batch } from "./schema";
import type { Finding } from "./validate";
import type { Draft } from "../suggestions/types";

// Only what fuzzy checks need leaves the browser: no IDs, amounts, dates or flags (T15).
const AI_COLUMN_TYPES: ColumnType[] = ["text", "category", "email", "phone"];

type Options = { batchRows?: number; maxBatches?: number };

/** A key that puts likely duplicates next to each other: email, else phone digits, else the first text. */
function groupKey(row: string[], cols: ColumnInfo[]): string {
  const email = cols.find((c) => c.type === "email" && row[c.index]);
  if (email) return "e:" + row[email.index].trim().toLowerCase();
  const phone = cols.find((c) => c.type === "phone" && row[c.index]);
  if (phone) return "p:" + row[phone.index].replace(/\D/g, "").slice(-8);
  const text = cols.find((c) => c.type === "text" && row[c.index]);
  return "t:" + (text ? foldKey(row[text.index]) : "");
}

/** Split the table into small batches for the model, keeping rows that share an email or phone together (C42). */
export function makeBatches(table: Table, columns: ColumnInfo[], opts: Options = {}): Batch[] {
  const size = opts.batchRows ?? LIMITS.batchRows;
  const max = opts.maxBatches ?? LIMITS.maxBatchesPerFile;
  const cols = columns.filter((c) => AI_COLUMN_TYPES.includes(c.type));
  if (cols.length === 0) return [];

  const groups = new Map<string, number[]>();
  table.rows.forEach((r, i) => {
    const key = groupKey(r, cols);
    groups.set(key, [...(groups.get(key) ?? []), i]);
  });

  // Pack whole groups into batches, so a group is split only if it alone is bigger than a batch.
  const packed: number[][] = [[]];
  for (const group of groups.values()) {
    for (let start = 0; start < group.length; start += size) {
      const part = group.slice(start, start + size);
      if (packed.at(-1)!.length + part.length > size) packed.push([]);
      packed.at(-1)!.push(...part);
    }
  }

  return packed
    .filter((rows) => rows.length > 0)
    .slice(0, max)
    .map((rows) => ({
      columns: cols.map((c) => ({ name: c.name, type: c.type })),
      rows: rows.map((i) => ({ row: i, values: cols.map((c) => table.rows[i][c.index]) })),
    }));
}

/** Turn validated findings back into table-level AI suggestions. */
export function toDrafts(findings: Finding[], batch: Batch, table: Table): Draft[] {
  return findings.map((f) => {
    const column = f.column < 0 ? -1 : table.headers.indexOf(batch.columns[f.column].name);
    const reason = f.duplicateOf !== undefined ? `${f.reason} (same as row ${table.rowIds[f.duplicateOf]})` : f.reason;
    return {
      row: f.row, column, oldValue: column < 0 ? "" : table.rows[f.row][column], newValue: f.newValue,
      action: f.action, issue: f.issue, reason, confidence: f.confidence, source: "ai" as const,
    };
  });
}
