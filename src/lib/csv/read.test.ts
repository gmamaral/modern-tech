import { describe, expect, it } from "vitest";
import { readCsv, type ReadOk } from "./read";
import { LIMITS } from "../limits";
import { big, bytes, files } from "@/test/fixtures";

const ok = (b: Uint8Array, opts?: Parameters<typeof readCsv>[1]): ReadOk => {
  const r = readCsv(b, opts);
  if (!r.ok) throw new Error(`expected ok, got ${r.code}`);
  return r;
};

describe("read: line endings (C04)", () => {
  it.each([
    ["CRLF", files.C04_crlf],
    ["CR", files.C04_cr],
    ["mixed", files.C04_mixed],
  ])("C04 reads %s line endings into the same rows", (label, file) => {
    // 1. Windows, old Mac and mixed files all end lines differently.
    const r = ok(file);
    // 2. After normalising, each gives clean rows with no stray \r in the last cell.
    expect(r.headers).toEqual(["a", "b"]);
    expect(r.rows[0]).toEqual(["1", "2"]);
    expect(r.rows.flat().some((c) => c.includes("\r"))).toBe(false);
    // 3. The report names what we found.
    expect(r.lineEnding).toBe(label);
  });
});

describe("read: delimiter (C05)", () => {
  it.each([
    [";", files.C05_semicolon],
    ["\t", files.C05_tab],
    ["|", files.C05_pipe],
    [",", files.C04_crlf],
  ])("C05 detects %j", (delimiter, file) => {
    // 1. pt-BR and EU exports use ";" because "," is their decimal mark; others use tab or pipe.
    // 2. We detect it, so "1.234,56" stays one cell and is not split at the comma.
    const r = ok(file);
    expect(r.delimiter).toBe(delimiter);
    expect(r.rows[0].length).toBe(r.headers.length);
  });

  it("C05 keeps 1.234,56 whole in a semicolon file", () => {
    // 1. The comma in the number is a decimal mark, not a separator.
    expect(ok(files.C05_semicolon).rows[0][1]).toBe("1.234,56");
  });
});

describe("read: quoting (C06, C07)", () => {
  it("C06 keeps delimiters, newlines and escaped quotes inside quoted fields", () => {
    // 1. RFC 4180: a quoted field may hold the delimiter, a line break, and "" for one quote.
    const r = ok(files.C06_quoted);
    // 2. The parser returns them as data, not as extra columns or rows.
    expect(r.rows).toEqual([["Acme, Inc.", "line 1\nline 2", '5" screen']]);
  });

  it("C07 reports an unbalanced quote instead of silently dropping rows", () => {
    // 1. A quote opens and never closes, so the rest of the file looks like one field.
    const r = ok(files.C07_unbalanced);
    // 2. We keep the data and list the problem with its row, so a person can see it.
    expect(r.issues).toContainEqual(expect.objectContaining({ code: "unbalanced_quote", row: 1 }));
  });
});

describe("read: ragged rows (C08)", () => {
  it("C08 pads short rows and keeps extra fields in an _extra column", () => {
    // 1. Row 1 has 2 fields under a 3-column header; row 2 has 4.
    const r = ok(files.C08_ragged);
    // 2. The short row is padded with empty cells to the table's full width, so it stays rectangular.
    expect(r.rows[0]).toEqual(["1", "2", "", ""]);
    // 3. The extra field goes to a new "_extra_1" column instead of being dropped.
    expect(r.headers).toEqual(["a", "b", "c", "_extra_1"]);
    expect(r.rows[1]).toEqual(["3", "4", "5", "6"]);
    expect(r.rows[2]).toEqual(["7", "8", "9", ""]);
    // 4. Both rows are reported.
    expect(r.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: "too_few_fields", row: 1 }),
        expect.objectContaining({ code: "too_many_fields", row: 2 }),
      ]),
    );
  });
});

describe("read: limits and time (T05, T07, T09, C13)", () => {
  it("T05 rejects more rows than the limit", () => {
    // 1. A file with one row more than allowed is refused with a clear message.
    const r = readCsv(big.rows(LIMITS.maxRows + 1));
    expect(r).toMatchObject({ ok: false, code: "too_many_rows" });
  });

  it("T05 rejects more columns than the limit", () => {
    // 1. Same for columns: wide files are refused before any work on them.
    expect(readCsv(big.columns(LIMITS.maxColumns + 1))).toMatchObject({ ok: false, code: "too_many_columns" });
  });

  it("T07 rejects a runaway quote that builds one giant cell", () => {
    // 1. An unclosed quote at the top swallows thousands of characters into one cell.
    const r = readCsv(files.T07_runaway_quote);
    // 2. The cell-length cap stops it and the message points at the likely cause.
    expect(r).toMatchObject({ ok: false, code: "cell_too_long" });
    if (!r.ok) expect(r.message).toMatch(/quote/i);
  });

  it("T09 stops parsing when it runs past the time limit", () => {
    // 1. A fake clock jumps a second per row, so the 2 s budget runs out on row 3.
    let t = 0;
    const r = readCsv(big.rows(100), { now: () => (t += 1000) });
    // 2. Parsing stops and the file is refused, instead of freezing the tab.
    expect(r).toMatchObject({ ok: false, code: "timeout" });
  });

  it("C13 reads a file just under the limits", () => {
    // 1. The biggest allowed file still parses, so the limits don't bite normal use.
    expect(ok(big.rows(LIMITS.maxRows)).rows.length).toBe(LIMITS.maxRows);
  });

  it("returns encoding and BOM info from decoding", () => {
    // 1. The report shows what encoding we read, without the caller decoding twice.
    expect(ok(files.C01_bom)).toMatchObject({ encoding: "utf-8", bomRemoved: true });
    expect(ok(bytes.cp1252("a\nã\n"))).toMatchObject({ encoding: "windows-1252" });
  });
});
