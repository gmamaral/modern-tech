import type { ReadOk } from "./read";
import { repairMojibake } from "./decode";

export type Table = {
  headers: string[];
  rows: string[][];
  /** Original 1-based data row number of each row, so findings point at the user's file. */
  rowIds: number[];
};

export type ReportItem = {
  code: string;
  message: string;
  count?: number;
  rows?: number[];
  columns?: string[];
};

export type Structured = { table: Table; report: ReportItem[] };

// A Map, not an object literal: `{ __proto__: "x" }` would set the prototype instead of adding a key.
const UNSAFE_HEADERS = new Map([
  ["__proto__", "_proto_"],
  ["constructor", "constructor_"],
  ["prototype", "prototype_"],
]);

export const NULL_TOKENS = new Set(["n/a", "na", "null", "none", "-", "--", "?", "#n/a", "nan"]);

// Zero-width space/joiners, word joiner, BOM and soft hyphen: invisible, never meaningful in data.
const INVISIBLE = /[​-‍⁠﻿­]/g;
const NBSP = /[  ]/g;

const DELIMITER_NAMES = { ",": "comma", ";": "semicolon", "\t": "tab", "|": "pipe" } as const;

function cleanHeaders(raw: string[], report: ReportItem[]): string[] {
  const trimmed: string[] = [];
  const blank: string[] = [];
  const unsafe: string[] = [];
  const dupes: string[] = [];
  const seen = new Map<string, number>();

  const headers = raw.map((h, i) => {
    let name = (repairMojibake(h) ?? h).replace(INVISIBLE, "").replace(NBSP, " ");
    const collapsed = name.trim().replace(/\s+/g, " ");
    if (collapsed !== name) trimmed.push(collapsed);
    name = collapsed;
    if (name === "") {
      name = `column_${i + 1}`;
      blank.push(name);
    }
    const safe = UNSAFE_HEADERS.get(name);
    if (safe) {
      unsafe.push(`${name} → ${safe}`);
      name = safe;
    }
    const key = name.toLowerCase();
    const n = (seen.get(key) ?? 0) + 1;
    seen.set(key, n);
    if (n > 1) {
      name = `${name}_${n}`;
      dupes.push(name);
    }
    return name;
  });

  if (trimmed.length) report.push({ code: "header_trimmed", message: "Trimmed spaces in headers.", columns: trimmed });
  if (blank.length) report.push({ code: "header_blank", message: "Named blank headers by position.", columns: blank });
  if (unsafe.length)
    report.push({ code: "header_renamed_unsafe", message: "Renamed headers that are reserved names in code.", columns: unsafe });
  if (dupes.length) report.push({ code: "header_duplicate", message: "Made duplicate headers unique.", columns: dupes });
  return headers;
}

type Counter = { count: number; columns: Set<string> };
const counter = (): Counter => ({ count: 0, columns: new Set() });
const bump = (c: Counter, column: string) => {
  c.count++;
  c.columns.add(column);
};

/** Third stage: automatic, reported fixes that change no meaning. The input is never mutated. */
export function sanitizeStructure(read: ReadOk): Structured {
  const report: ReportItem[] = [];
  const encodingName = read.encoding === "utf-8" ? "UTF-8" : "Windows-1252 (old Excel export)";
  report.push({ code: "encoding", message: `Read as ${encodingName}.` });
  if (read.bomRemoved) report.push({ code: "bom_removed", message: "Removed the byte-order mark (BOM) at the start." });
  report.push({ code: "line_endings", message: `Line endings: ${read.lineEnding}, normalised.` });
  report.push({ code: "delimiter", message: `Delimiter: ${DELIMITER_NAMES[read.delimiter]}.` });
  for (const issue of read.issues)
    report.push({ code: issue.code, message: `Row ${issue.row}: ${issue.detail}`, rows: [issue.row] });

  const headers = cleanHeaders(read.headers, report);

  const mojibake = counter();
  const invisible = counter();
  const trimmed = counter();
  const nulls = counter();
  const rows: string[][] = [];
  const rowIds: number[] = [];
  const blankRows: number[] = [];

  read.rows.forEach((raw, r) => {
    const row = raw.map((cell, c) => {
      const column = headers[c];
      let v = cell;
      const repaired = repairMojibake(v);
      if (repaired !== null) {
        v = repaired;
        bump(mojibake, column);
      }
      const visible = v.replace(INVISIBLE, "").replace(NBSP, " ");
      if (visible !== v) bump(invisible, column);
      v = visible;
      const t = v.trim();
      if (t !== v) bump(trimmed, column);
      v = t;
      if (v !== "" && NULL_TOKENS.has(v.toLowerCase())) {
        bump(nulls, column);
        v = "";
      }
      return v;
    });
    if (row.every((c) => c === "")) blankRows.push(r + 1);
    else {
      rows.push(row);
      rowIds.push(r + 1);
    }
  });

  const add = (code: string, message: string, c: Counter) => {
    if (c.count) report.push({ code, message, count: c.count, columns: [...c.columns] });
  };
  add("mojibake_repaired", "Repaired garbled accents (mojibake), e.g. “SÃ£o” → “São”.", mojibake);
  add("invisible_removed", "Removed invisible characters (zero-width, non-breaking spaces).", invisible);
  add("trimmed", "Trimmed leading and trailing spaces.", trimmed);
  add("null_tokens", "Mapped null markers (N/A, null, -, ?) to empty.", nulls);
  if (blankRows.length)
    report.push({ code: "blank_rows_dropped", message: "Dropped blank rows.", count: blankRows.length, rows: blankRows });

  return { table: { headers, rows, rowIds }, report };
}
