import { describe, expect, it } from "vitest";
import { runRules } from "./rules";
import { ingest, type Ingested } from "../csv/ingest";
import { sanitizeValues } from "../values/sanitize-values";
import { messyCrmCsv } from "@/samples/messy-crm";
import { productCatalogBytes } from "@/samples/product-catalog";
import { threats } from "@/test/fixtures";

const load = (b: Uint8Array) => {
  const r = ingest(b);
  if (!r.ok) throw new Error(r.code);
  return r;
};
const crm = load(new TextEncoder().encode(messyCrmCsv));
const catalog = load(productCatalogBytes());
const rules = (d: Ingested) => runRules(d.table, d.columns, sanitizeValues(d.table, d.columns));
const at = (d: Ingested, column: string, oldValue: string) =>
  rules(d).filter((s) => s.column === d.table.headers.indexOf(column) && s.oldValue === oldValue);

describe("rules: missing values", () => {
  it("flags an empty cell in a column that is almost always filled", () => {
    // 1. Every customer but one has a phone, so the empty one is a gap worth showing.
    const phone = crm.table.headers.indexOf("phone");
    expect(rules(crm)).toContainEqual(
      expect.objectContaining({ column: phone, oldValue: "", issue: "missing", source: "rule", action: "flag" }),
    );
  });

  it("does not flag empty cells in a mostly-empty column", () => {
    // 1. Notes are optional: only 3 of 21 rows have one, so empty is normal there.
    const notes = crm.table.headers.indexOf("notes");
    expect(rules(crm).filter((s) => s.column === notes && s.issue === "missing")).toEqual([]);
  });
});

describe("rules: exact duplicates (C41)", () => {
  it("C41 finds a duplicate once values are sanitized, ignoring the row ID", () => {
    // 1. Two Ana Souza rows differ only by a trailing space in the email, "Active" vs "active" and their IDs.
    // 2. Compared after sanitizing, they are the same record; the later copy gets a delete suggestion.
    const dups = rules(crm).filter((s) => s.issue === "duplicate");
    expect(dups).toHaveLength(1);
    expect(dups[0]).toMatchObject({ action: "delete_row", column: -1, row: 13, reason: expect.stringMatching(/row 1\b/) });
  });

  it("C41 finds the repeated product in the catalog", () => {
    expect(rules(catalog).filter((s) => s.issue === "duplicate")).toHaveLength(1);
  });
});

describe("rules: format errors (C25, C33, C35, C39)", () => {
  it.each([
    ["email", "diego@"],
    ["phone", "5.51199E+12"],
    ["signup_date", "2025-02-30"],
  ])("flags the bad %s %s", (column, value) => {
    // 1. The value can't be read as its column's type, and no automatic fix exists.
    expect(at(crm, column, value)).toContainEqual(expect.objectContaining({ issue: "format", action: "flag" }));
  });

  it("C25 flags a barcode destroyed by scientific notation", () => {
    expect(at(catalog, "barcode", "7.89123E+12")).toContainEqual(
      expect.objectContaining({ issue: "format", reason: expect.stringMatching(/re-export/i) }),
    );
  });
});

describe("rules: out of range (C43)", () => {
  it("C43 flags a negative stock count", () => {
    // 1. Every other stock value is zero or more; -5 units can't be on a shelf.
    expect(at(catalog, "stock", "-5")).toContainEqual(expect.objectContaining({ issue: "out_of_range" }));
  });

  it("C43 flags an order value far outside the column's spread", () => {
    // 1. 987.654,00 is hundreds of times the typical order here.
    expect(at(crm, "last_order_value", "987.654,00")).toContainEqual(expect.objectContaining({ issue: "out_of_range" }));
  });
});

describe("rules: sentinels (C20)", () => {
  it.each([
    ["signup_date", "1900-01-01"],
    ["last_order_value", "0"],
    ["phone", "000-000-0000"],
  ])("C20 flags the placeholder %s %s", (column, value) => {
    // 1. These values are what systems write when the real one is unknown.
    // 2. We suggest clearing them, so they count as missing instead of as data.
    expect(at(crm, column, value)).toContainEqual(expect.objectContaining({ issue: "sentinel", newValue: "" }));
  });
});

describe("rules: inconsistent categories (C17)", () => {
  it("C17 suggests the most common spelling within a group", () => {
    // 1. "Sao Paulo" and "são paulo" are São Paulo, the spelling most rows use.
    expect(at(crm, "city", "Sao Paulo")).toContainEqual(expect.objectContaining({ issue: "inconsistent", newValue: "São Paulo" }));
    expect(at(crm, "status", "ACTIVE")).toContainEqual(expect.objectContaining({ newValue: "active" }));
  });
});

describe("rules: suspicious cells (T02, T01, C44)", () => {
  it.each(threats.T02_injection)("T02 flags an instruction-like cell: %s", (payload) => {
    // 1. A cell talks to an AI instead of describing a customer.
    // 2. The rule flags it without asking any model, so a fooled model can't hide it.
    const table = { headers: ["notes"], rows: [[payload], ["ok"]], rowIds: [1, 2] };
    const cols = [{ index: 0, name: "notes", type: "text" as const, confidence: 1, filled: 2 }];
    expect(runRules(table, cols, [])).toContainEqual(expect.objectContaining({ row: 0, issue: "suspicious" }));
  });

  it("T02 flags the injection cell in the CRM sample", () => {
    const notes = crm.table.headers.indexOf("notes");
    expect(rules(crm)).toContainEqual(expect.objectContaining({ column: notes, issue: "suspicious", reason: expect.stringMatching(/instruction/i) }));
  });

  it("T01 flags a formula cell so it is visible before export", () => {
    // 1. A cell starting with = would run in a spreadsheet. Export neutralises it; here we make it visible.
    const notes = crm.table.headers.indexOf("notes");
    expect(rules(crm)).toContainEqual(expect.objectContaining({ column: notes, issue: "suspicious", reason: expect.stringMatching(/formula/i) }));
  });

  it("T01 does not flag phone numbers or negative numbers that start with + or -", () => {
    // 1. "+55 11..." and "-5" are data, not formulas.
    const flagged = rules(catalog).filter((s) => s.issue === "suspicious" && /formula/i.test(s.reason));
    expect(flagged.map((s) => s.oldValue)).toEqual(["@SUM(1+1)*cmd|' /C calc'!A0"]);
  });

  it("C44 flags a throwaway email domain and keyboard-mash names", () => {
    expect(at(crm, "email", "asdf@mailinator.com")).toContainEqual(expect.objectContaining({ issue: "suspicious" }));
    expect(at(crm, "full_name", "asdf asdf")).toContainEqual(expect.objectContaining({ issue: "suspicious" }));
  });
});
