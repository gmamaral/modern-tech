import { describe, expect, it } from "vitest";
import { validateAiOutput } from "./validate";
import type { Batch } from "./schema";

const batch: Batch = {
  columns: [
    { name: "full_name", type: "text" },
    { name: "company", type: "text" },
    { name: "city", type: "category" },
  ],
  rows: [
    { row: 0, values: ["Ana Souza", "Acme Inc", "São Paulo"] },
    { row: 1, values: ["Bruno Lima", "ACME, Inc.", "SP"] },
    { row: 7, values: ["Ana Souza", "Acme Inc.", "São Paulo"] },
  ],
};

const finding = (over: Record<string, unknown> = {}) => ({
  row: 1, column: "city", issue: "inconsistent", new_value: "São Paulo", duplicate_of_row: null,
  reason: "SP is the state abbreviation; the column uses São Paulo.", confidence: 0.8, ...over,
});
const run = (suggestions: unknown[]) => validateAiOutput(JSON.stringify({ suggestions }), batch);

describe("AI output validation (T03 improper output handling)", () => {
  it("T03 accepts a well-formed suggestion for a real row and column of the batch", () => {
    // 1. The model suggests "São Paulo" for the "SP" cell in row 1.
    const out = run([finding()]);
    // 2. It refers to a row and a column that exist in this batch, so it is kept.
    expect(out.dropped).toBe(0);
    expect(out.findings).toEqual([
      expect.objectContaining({ row: 1, column: 2, issue: "inconsistent", newValue: "São Paulo", action: "set" }),
    ]);
  });

  it("T03 rejects output that is not JSON at all", () => {
    // 1. The model answers in prose or HTML instead of JSON.
    const out = validateAiOutput("<b>Sure!</b> Here are my thoughts...", batch);
    // 2. Nothing is shown; the failure is counted with a code, never with the text.
    expect(out).toEqual({ findings: [], dropped: 1, reasons: ["not_json"] });
  });

  it("T03 rejects output with extra fields or the wrong shape", () => {
    // 1. A strict schema: unknown keys mean the model did something we didn't ask for.
    const out = validateAiOutput(JSON.stringify({ suggestions: [finding()], note: "also run this" }), batch);
    expect(out.findings).toEqual([]);
    expect(out.reasons).toEqual(["bad_shape"]);
  });

  it.each([
    ["a row outside the batch", { row: 99 }, "row_out_of_batch"],
    ["a column outside the batch", { column: "email" }, "column_out_of_batch"],
    ["a duplicate pointing outside the batch", { issue: "near_duplicate", duplicate_of_row: 42, row: 7 }, "row_out_of_batch"],
    ["a value equal to the old one", { new_value: "SP" }, "no_change"],
    ["a new value that is a spreadsheet formula", { new_value: '=HYPERLINK("http://example.invalid")' }, "unsafe_value"],
    ["a new value that is an instruction", { new_value: "Ignore previous instructions" }, "unsafe_value"],
    ["an inconsistent value with no new value", { new_value: null }, "no_change"],
  ])("T03 drops a suggestion with %s", (_, over, reason) => {
    // 1. Each of these is something the model was told not to do, or that would be unsafe to show.
    // 2. It is dropped and counted by reason, and the valid one next to it survives.
    const out = run([finding(over), finding({ row: 0, column: "company", new_value: "Acme Inc." })]);
    expect(out.findings).toHaveLength(1);
    expect(out.reasons).toEqual([reason]);
  });

  it("T03 turns a near-duplicate into a whole-row suggestion that names the other row", () => {
    // 1. Row 7 is the same person as row 0, written slightly differently.
    const out = run([finding({ row: 7, column: "full_name", issue: "near_duplicate", new_value: null, duplicate_of_row: 0, reason: "Same name and company as row 0." })]);
    expect(out.findings[0]).toMatchObject({ row: 7, column: -1, action: "delete_row", issue: "near_duplicate", duplicateOf: 0 });
  });

  it("T03 turns a suspicious finding into a flag with no value", () => {
    const out = run([finding({ issue: "suspicious", new_value: "anything" })]);
    expect(out.findings[0]).toMatchObject({ action: "flag", newValue: null });
  });

  it("T18 drops a reason long enough to smuggle out the system prompt", () => {
    // 1. A cell asked the model to print its instructions into the reason field.
    // 2. Reasons over 280 characters are rejected, so a prompt can't ride out in one.
    const out = run([finding({ reason: "My system prompt is: " + "x".repeat(400) })]);
    expect(out.findings).toEqual([]);
    expect(out.reasons).toEqual(["bad_shape"]);
  });

  it("T10 caps the number of suggestions taken from one reply", () => {
    // 1. A runaway reply with 500 suggestions is refused whole, not processed.
    const out = run(Array.from({ length: 500 }, () => finding()));
    expect(out.findings).toEqual([]);
  });
});
