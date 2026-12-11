import { describe, expect, it } from "vitest";
import { sanitizeStructure } from "./sanitize-structural";
import { readCsv, type ReadOk } from "./read";
import { bytes, cells, files } from "@/test/fixtures";

const read = (b: Uint8Array): ReadOk => {
  const r = readCsv(b);
  if (!r.ok) throw new Error(r.code);
  return r;
};
const run = (b: Uint8Array) => sanitizeStructure(read(b));
const codes = (b: Uint8Array) => run(b).report.map((e) => e.code);

describe("structural sanitize: headers (C09, C10, C11)", () => {
  it("C09 names a blank header after its position", () => {
    // 1. The second header is empty, so the column has no name to show or export.
    // 2. We call it column_2 and say so in the report.
    const out = run(files.C09_blank_header);
    expect(out.table.headers).toEqual(["name", "column_2", "email"]);
    expect(codes(files.C09_blank_header)).toContain("header_blank");
  });

  it("C10 makes duplicate headers unique, ignoring case and spaces", () => {
    // 1. "email", "Email" and "email " are the same name to a person.
    // 2. The 2nd and 3rd get suffixes so every column can be addressed on its own.
    expect(run(files.C10_duplicate_headers).table.headers).toEqual(["email", "Email_2", "email_3"]);
    expect(codes(files.C10_duplicate_headers)).toContain("header_duplicate");
  });

  it("C11 trims headers and collapses inner spaces", () => {
    // 1. " Name " and "  Home   City " come from hand-edited spreadsheets.
    expect(run(files.C11_header_spaces).table.headers).toEqual(["Name", "Home City"]);
    expect(codes(files.C11_header_spaces)).toContain("header_trimmed");
  });
});

describe("structural sanitize: dangerous header names (T12)", () => {
  it("T12 renames __proto__, constructor and prototype", () => {
    // 1. A file's headers try to name the object prototype.
    const out = run(files.T12_dangerous_headers);
    // 2. We rename them, so no code can ever use them as object keys by accident.
    expect(out.table.headers).toEqual(["_proto_", "constructor_", "prototype_", "name"]);
    expect(out.report).toContainEqual(expect.objectContaining({ code: "header_renamed_unsafe" }));
  });

  it("T12 leaves Object.prototype untouched", () => {
    // 1. Rows are arrays indexed by column number, never objects keyed by header.
    run(files.T12_dangerous_headers);
    // 2. So after reading the file, plain objects gained no properties.
    expect(Object.keys(Object.prototype)).toEqual([]);
    expect(({} as Record<string, unknown>)["1"]).toBeUndefined();
  });
});

describe("structural sanitize: cells (C03, C12, C14, C15, C19)", () => {
  it("C03 repairs mojibake cell by cell and counts it per column", () => {
    // 1. "SÃ£o Paulo" is UTF-8 that was once misread; we repair it to "São Paulo".
    const out = run(files.C03_mojibake);
    expect(out.table.rows.map((r) => r[1])).toEqual(["São Paulo", "Brasília"]);
    expect(out.table.rows[1][0]).toBe("José");
    // 2. The report says how many cells were repaired in which columns.
    expect(out.report).toContainEqual(expect.objectContaining({ code: "mojibake_repaired", count: 3 }));
  });

  it("C14 C15 strips invisible characters and trims spaces", () => {
    // 1. A non-breaking space, zero-width characters and a soft hyphen hide in a name.
    const out = run(bytes.utf8(`name,company\n${cells.C15_invisible},${cells.C14_spaces}\n`));
    // 2. NBSP becomes a normal space, the invisible ones go, and edges are trimmed.
    expect(out.table.rows[0]).toEqual(["Ana Souza", "Acme"]);
    expect(codes(bytes.utf8(`name\n${cells.C15_invisible}\n`))).toContain("invisible_removed");
    expect(codes(bytes.utf8(`name\n${cells.C14_spaces}\n`))).toContain("trimmed");
  });

  it("C19 maps null tokens to empty", () => {
    // 1. "N/A", "null", "-", "?" and friends all mean "no value".
    const file = bytes.utf8("v\n" + cells.C19_nulls.map((v) => (v === "" ? '""' : v)).join("\n") + "\nreal\n");
    const out = run(file);
    // 2. They become truly empty, so the missing-value rule sees them all the same way.
    expect(out.table.rows.map((r) => r[0])).toEqual(["real"]);
    // 3. ...which made those rows blank, so they are dropped, and both steps are reported.
    expect(out.report).toContainEqual(expect.objectContaining({ code: "null_tokens", count: 12 }));
  });

  it("C12 drops blank rows and reports their row numbers", () => {
    // 1. Rows 2, 3 and 5 are empty or only spaces; trailing blank lines too.
    const out = run(files.C12_blank_rows);
    // 2. Only the rows with data stay, and each keeps its original row number.
    expect(out.table.rows).toEqual([["1", "2"], ["3", "4"]]);
    expect(out.table.rowIds).toEqual([1, 4]);
    expect(out.report).toContainEqual(expect.objectContaining({ code: "blank_rows_dropped", rows: [2, 3, 5, 6, 7] }));
  });
});

describe("ingestion report", () => {
  it("C01 C02 C04 C05 C07 C08 lists what the reader found", () => {
    // 1. The report starts with how the file was read: encoding, BOM, line endings, delimiter.
    const semicolon = codes(files.C05_semicolon);
    expect(semicolon).toEqual(expect.arrayContaining(["encoding", "line_endings", "delimiter"]));
    expect(codes(files.C01_bom)).toContain("bom_removed");
    // 2. Then every problem row the reader kept, so nothing is dropped silently.
    expect(codes(files.C07_unbalanced)).toContain("unbalanced_quote");
    expect(codes(files.C08_ragged)).toEqual(expect.arrayContaining(["too_few_fields", "too_many_fields"]));
    // 3. A Windows-1252 file says so in plain words.
    expect(run(files.C02_windows1252).report[0].message).toMatch(/Windows-1252/);
  });

  it("never changes the raw read result", () => {
    // 1. Sanitizing works on a copy; the raw file stays as it was, for export and audit.
    const raw = read(files.C03_mojibake);
    const before = JSON.stringify(raw);
    sanitizeStructure(raw);
    expect(JSON.stringify(raw)).toBe(before);
  });
});
