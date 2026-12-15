import Papa from "papaparse";
import type { Table } from "../csv/sanitize-structural";
import type { Delimiter } from "../csv/read";

// Characters that make a spreadsheet read a cell as a formula, plain and full-width (OWASP CSV Injection).
const TRIGGER = /^[=+\-@\t\r\n＝＋－＠]/;
// Real numbers and E.164 phones can't run as formulas and must stay numeric (T01).
const NUMERIC = /^[+-]?(?:\d{1,30}(?:\.\d{1,30})?|\.\d{1,30})(?:[eE][+-]?\d{1,4})?$/;
const PHONE = /^\+\d{6,15}(?:;ext=\d{1,6})?$/;

/** The neutralised value (a leading '), or null when the value is safe as it is. */
export function neutralize(value: string): string | null {
  if (!TRIGGER.test(value)) return null;
  if (NUMERIC.test(value) || PHONE.test(value)) return null;
  return `'${value}`;
}

export type Exported = {
  text: string;
  bytes: Uint8Array;
  /** Neutralised cells: the user's row number (0 = the header row) and the column name. */
  neutralized: { row: number; column: string }[];
};

/** Last stage: the cleaned table as CSV, in the file's own delimiter, safe to open in a spreadsheet. */
export function exportCsv(table: Table, delimiter: Delimiter): Exported {
  const neutralized: Exported["neutralized"] = [];
  const safe = (value: string, row: number, column: string) => {
    const n = neutralize(value);
    if (n === null) return value;
    neutralized.push({ row, column });
    return n;
  };

  const headers = table.headers.map((h) => safe(h, 0, h));
  const rows = table.rows.map((r, i) => r.map((v, c) => safe(v, table.rowIds[i], table.headers[c])));

  const body = Papa.unparse(
    { fields: headers, data: rows },
    {
      delimiter,
      newline: "\r\n",
      // Neutralised cells are always quoted, so the ' and the value stay one field.
      quotes: (value: unknown) => typeof value === "string" && value.startsWith("'"),
    },
  );
  const text = "﻿" + body + "\r\n";
  return { text, bytes: new TextEncoder().encode(text), neutralized };
}
