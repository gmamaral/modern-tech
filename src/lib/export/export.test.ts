import { describe, expect, it } from "vitest";
import Papa from "papaparse";
import { exportCsv, neutralize } from "./export";
import { threats } from "@/test/fixtures";
import type { Table } from "../csv/sanitize-structural";

const table = (rows: string[][], headers = ["a", "b"]): Table => ({ headers, rows, rowIds: rows.map((_, i) => i + 1) });
const parse = (text: string, delimiter: string) => Papa.parse<string[]>(text.replace(/^﻿/, ""), { delimiter }).data.filter((r) => r.length > 1 || r[0] !== "");

describe("export: formula injection is neutralised (T01)", () => {
  it.each(threats.T01_formulas)("T01 neutralises %j", (payload) => {
    // 1. Every trigger character, including the full-width ＝ and a leading tab, CR or LF, gets a leading quote.
    expect(neutralize(payload)).toBe(`'${payload}`);
  });

  it("T01 keeps real numbers and E.164 phones as they are", () => {
    // 1. A negative amount or a phone starting with + can't run as a formula, and must stay numeric.
    for (const v of ["-150", "-12.5", "+5511987654321", "+5511987654321;ext=12", "1e5", "0.5"]) expect(neutralize(v)).toBeNull();
    // 2. Plain text is untouched.
    expect(neutralize("São Paulo")).toBeNull();
  });

  it("T01 neutralises headers and AI or edited values too, and lists every cell it changed", () => {
    // 1. A dangerous header and a dangerous value that came from a suggestion.
    const out = exportCsv(table([["=1+2", "-150"], ["ok", "@SUM(A1)"]], ["=cmd", "b"]), ",");
    // 2. The report names each neutralised cell by the user's row number (0 = header row).
    expect(out.neutralized).toEqual([
      { row: 0, column: "=cmd" },
      { row: 1, column: "=cmd" },
      { row: 2, column: "b" },
    ]);
    expect(out.text).toContain(`"'=1+2"`);
  });

  it("T01 the OWASP ';' case can't start a new cell: the field is quoted and its quotes doubled", () => {
    const payload = '=1+2";=1+2';
    const out = exportCsv(table([[payload, "x"]]), ";");
    // 1. Read back with the same delimiter: still two cells, and the first one starts with the quote.
    const rows = parse(out.text, ";");
    expect(rows[1]).toEqual([`'${payload}`, "x"]);
  });
});

describe("export: format", () => {
  it("keeps the original delimiter, writes UTF-8 with a BOM and CRLF, and round-trips accents", () => {
    const out = exportCsv(table([["João", "1234.56"], ["São Paulo; SP", "x"]]), ";");
    // 1. The BOM makes Excel open UTF-8 accents correctly; RFC 4180 lines end in CRLF.
    expect(out.text.startsWith("﻿")).toBe(true);
    expect(out.text).toContain("\r\n");
    // 2. A value containing the delimiter is quoted, so it stays one cell.
    expect(parse(out.text, ";")).toEqual([["a", "b"], ["João", "1234.56"], ["São Paulo; SP", "x"]]);
    expect(out.neutralized).toEqual([]);
  });

  it("encodes to UTF-8 bytes for the download", () => {
    const out = exportCsv(table([["ç", "1"]]), ",");
    // 1. BOM bytes, then the text.
    expect([...out.bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    expect(new TextDecoder().decode(out.bytes)).toBe(out.text.slice(1));
  });
});
