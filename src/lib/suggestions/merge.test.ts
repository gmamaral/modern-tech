import { describe, expect, it } from "vitest";
import { mergeSuggestions } from "./merge";
import type { Draft } from "./types";

const draft = (p: Partial<Draft>): Draft => ({
  row: 0, column: 0, oldValue: "x", newValue: "y", action: "set", issue: "format", reason: "r", confidence: 0.9, source: "sanitize", ...p,
});

describe("merging suggestions from sanitize, rules and AI", () => {
  it("T19 keeps the rule when a rule and the AI disagree on a cell", () => {
    // 1. A rule says this phone is a placeholder; the AI proposes a reformatted number for the same cell.
    const merged = mergeSuggestions([
      draft({ source: "rule", issue: "sentinel", newValue: "" }),
      draft({ source: "ai", issue: "inconsistent", newValue: "+5500000000" }),
    ]);
    // 2. Deterministic findings win: the AI's guess is dropped, so the person sees one clear suggestion.
    expect(merged).toHaveLength(1);
    expect(merged[0]).toMatchObject({ source: "rule" });
  });

  it("T19 keeps the sanitizer over the AI on the same cell", () => {
    const merged = mergeSuggestions([draft({ source: "ai", confidence: 0.99 }), draft({ source: "sanitize", confidence: 0.6 })]);
    // 1. Even a very confident AI suggestion loses to a parsed, testable one.
    expect(merged.map((s) => s.source)).toEqual(["sanitize"]);
  });

  it("keeps the rule over the sanitizer on the same cell", () => {
    // 1. A placeholder phone shouldn't be reformatted to E.164; it should be cleared.
    const merged = mergeSuggestions([draft({ source: "sanitize" }), draft({ source: "rule", issue: "sentinel", newValue: "" })]);
    expect(merged.map((s) => s.source)).toEqual(["rule"]);
  });

  it("keeps a rule's duplicate over the AI's near-duplicate for the same row", () => {
    const merged = mergeSuggestions([
      draft({ source: "ai", column: -1, action: "delete_row", issue: "near_duplicate", newValue: null }),
      draft({ source: "rule", column: -1, action: "delete_row", issue: "duplicate", newValue: null }),
    ]);
    expect(merged.map((s) => s.issue)).toEqual(["duplicate"]);
  });

  it("keeps suggestions on different cells side by side", () => {
    // 1. No conflict: one per cell, each with a stable id.
    const merged = mergeSuggestions([draft({ column: 0 }), draft({ column: 1, source: "ai" }), draft({ row: 1, source: "rule" })]);
    expect(merged).toHaveLength(3);
    expect(new Set(merged.map((s) => s.id)).size).toBe(3);
  });

  it("orders suggestions by row, then column", () => {
    const merged = mergeSuggestions([draft({ row: 2 }), draft({ row: 0, column: 3 }), draft({ row: 0, column: 1 })]);
    expect(merged.map((s) => [s.row, s.column])).toEqual([[0, 1], [0, 3], [2, 0]]);
  });
});
