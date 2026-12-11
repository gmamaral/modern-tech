import { describe, expect, it } from "vitest";
import { inferColumns } from "./infer";
import type { Table } from "./sanitize-structural";
import { cells } from "@/test/fixtures";

const column = (header: string, values: string[]): Table => ({
  headers: [header],
  rows: values.map((v) => [v]),
  rowIds: values.map((_, i) => i + 1),
});
const typeOf = (header: string, values: string[]) => inferColumns(column(header, values))[0];

describe("type inference", () => {
  it.each([
    ["email", "contact", ["a@example.com", "B@EXAMPLE.ORG", "mailto:c@example.com", "john@"]],
    ["phone", "phone", cells.C34_phones],
    ["phone", "mobile", ["+55 11 98765-4321", "5.51199E+12", "(11) 91234-5678", "11 3456-7890"]],
    ["date", "signup_date", [...cells.C29_mixed_dates, cells.C30_excel_serial]],
    ["number", "amount", ["1.234,56", "R$ 980,00", "(150,00)", "2.450,00", "0"]],
    ["number", "price", cells.C22_currency],
    ["boolean", "vip", ["sim", "não", "Y", "N", "yes", "1", "0"]],
    ["id", "customer_id", cells.C27_zeros],
    ["id", "barcode", ["7891234567895", "7.89123E+12", "7891234567901"]],
    ["category", "status", ["active", "Active", "ACTIVE", "inactive", "churned", "active", "Ativo", "active"]],
    ["text", "notes", ["Prefers email", "Call after 5pm", "Met at the expo in March", "VIP since 2019"]],
  ])("infers %s for a %s column", (type, header, values) => {
    // 1. A column's values, plus a hint from its header, point to one type.
    // 2. The share of values that match decides it; a few bad values don't change the type.
    expect(typeOf(header, values).type).toBe(type);
  });

  it("gives a confidence equal to the share of values that fit", () => {
    // 1. Three of four values are emails and one is broken.
    const result = typeOf("email", ["a@example.com", "b@example.com", "c@example.com", "not an email"]);
    // 2. The type is still email, with 75% confidence, which the UI shows next to the column.
    expect(result).toMatchObject({ type: "email", confidence: 0.75 });
  });

  it("ignores empty cells when measuring confidence", () => {
    // 1. Missing values are a separate problem; they don't make a date column less of a date.
    expect(typeOf("date", ["2025-01-01", "", "", "2025-02-01"])).toMatchObject({ type: "date", confidence: 1 });
  });

  it("calls an all-empty column text with zero confidence", () => {
    // 1. With no values there is no evidence, and we say so instead of guessing.
    expect(typeOf("x", ["", ""])).toMatchObject({ type: "text", confidence: 0 });
  });

  it("does not call 1/0 a number when the column is clearly boolean", () => {
    // 1. 1 and 0 are numbers too, but with yes/no beside them they mean true/false.
    expect(typeOf("active", ["1", "0", "yes", "no"]).type).toBe("boolean");
  });

  it("does not call a numeric ID column a number", () => {
    // 1. IDs and ZIP codes look numeric, but summing or reformatting them would break them.
    expect(typeOf("sku", ["000123", "000124", "125"]).type).toBe("id");
  });
});
