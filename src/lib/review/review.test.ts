import { describe, expect, it } from "vitest";
import { applyReview, counts, initialReview, matching, reviewReducer, type ReviewState } from "./review";
import type { Suggestion } from "../suggestions/types";
import type { Table } from "../csv/sanitize-structural";

const table: Table = {
  headers: ["name", "phone", "date"],
  rows: [
    ["Ana", "11 98765-4321", "03/04/2025"],
    ["Bruno", "11 91234-5678", "2025-01-02"],
    ["Ana", "11 98765-4321", "03/04/2025"],
  ],
  rowIds: [1, 2, 4],
};

const s = (p: Partial<Suggestion> & Pick<Suggestion, "id" | "row" | "column">): Suggestion => ({
  oldValue: "", newValue: null, action: "set", issue: "format", reason: "r", confidence: 0.9, source: "sanitize", ...p,
});

const suggestions: Suggestion[] = [
  s({ id: "phone0", row: 0, column: 1, oldValue: "11 98765-4321", newValue: "+5511987654321" }),
  s({ id: "phone1", row: 1, column: 1, oldValue: "11 91234-5678", newValue: "+5511912345678" }),
  s({ id: "date0", row: 0, column: 2, oldValue: "03/04/2025", action: "flag", issue: "ambiguous", alternatives: ["2025-04-03", "2025-03-04"], confidence: 0.5 }),
  s({ id: "dup2", row: 2, column: -1, action: "delete_row", issue: "duplicate", source: "rule" }),
];

const run = (...actions: Parameters<typeof reviewReducer>[1][]) =>
  actions.reduce<ReviewState>((state, a) => reviewReducer(state, a), initialReview);

describe("review: a person decides every change", () => {
  it("starts with everything pending and nothing applied", () => {
    // 1. No decision yet: the table comes back unchanged.
    expect(counts(suggestions, initialReview)).toEqual({ found: 4, fixed: 0, rejected: 0, kept: 0, pending: 4 });
    expect(applyReview(table, suggestions, initialReview.decisions)).toEqual(table);
  });

  it("applies accepted changes, skips rejected ones and never mutates the input", () => {
    const state = run({ type: "accept", id: "phone0" }, { type: "reject", id: "phone1" });
    const out = applyReview(table, suggestions, state.decisions);
    // 1. The accepted phone changes; the rejected one stays as the user wrote it.
    expect(out.rows[0][1]).toBe("+5511987654321");
    expect(out.rows[1][1]).toBe("11 91234-5678");
    // 2. The original table is untouched, so undo and re-export always start from the same data.
    expect(table.rows[0][1]).toBe("11 98765-4321");
    expect(counts(suggestions, state)).toMatchObject({ fixed: 1, rejected: 1, pending: 2 });
  });

  it("C28 settles an ambiguous date by editing it to one of its readings", () => {
    // 1. The person picks the day-first reading for a flagged date.
    const state = run({ type: "edit", id: "date0", value: "2025-04-03" });
    expect(applyReview(table, suggestions, state.decisions).rows[0][2]).toBe("2025-04-03");
    expect(counts(suggestions, state).fixed).toBe(1);
  });

  it("keeps a flagged value as it is when the flag is accepted", () => {
    // 1. Accepting a flag means "I've seen it, leave it": no value changes, but it's no longer pending.
    const state = run({ type: "accept", id: "date0" });
    expect(applyReview(table, suggestions, state.decisions).rows[0][2]).toBe("03/04/2025");
    expect(counts(suggestions, state)).toMatchObject({ kept: 1, pending: 3 });
  });

  it("C41 removes a duplicate row only once it's accepted, keeping the other row ids", () => {
    const out = applyReview(table, suggestions, run({ type: "accept", id: "dup2" }).decisions);
    // 1. Row 4 of the user's file goes; rows 1 and 2 stay with their original numbers.
    expect(out.rows).toHaveLength(2);
    expect(out.rowIds).toEqual([1, 2]);
  });

  it("accepts all of one issue type or source in one step, skipping flags and decided ones", () => {
    const ids = matching(suggestions, { issue: "format" }).map((x) => x.id);
    // 1. "format" matches both phones; the flag is ambiguous, so it's not part of it.
    expect(ids).toEqual(["phone0", "phone1"]);
    const state = run({ type: "reject", id: "phone1" }, { type: "acceptMany", ids: matching(suggestions, { source: "sanitize" }).map((x) => x.id) });
    // 2. The earlier reject stands, the flag stays pending, the other phone is accepted.
    expect(state.decisions).toEqual({ phone0: { status: "accepted" }, phone1: { status: "rejected" } });
  });

  it("never lets accept-all take an AI suggestion, even when the filter matches it", () => {
    const withAi = [...suggestions, s({ id: "ai1", row: 1, column: -1, action: "delete_row", issue: "near_duplicate", source: "ai" })];
    // 1. Filtering by source "ai" matches the AI suggestion, but accept-all leaves it out.
    expect(matching(withAi, { source: "ai" })).toEqual([]);
    // 2. The same holds when filtering by its issue type.
    expect(matching(withAi, { issue: "near_duplicate" })).toEqual([]);
    // 3. With no filter, accept-all still takes the other changes, never the AI one.
    expect(matching(withAi, {}).map((x) => x.id)).toEqual(["phone0", "phone1", "dup2"]);
  });

  it("filters by minimum confidence", () => {
    expect(matching(suggestions, { minConfidence: 0.8 }).map((x) => x.id)).toEqual(["phone0", "phone1", "dup2"]);
  });

  it("undoes the last action, including a whole accept-all", () => {
    // 1. Accept one, then accept all, then undo once: only the accept-all is rolled back.
    const state = run(
      { type: "accept", id: "dup2" },
      { type: "acceptMany", ids: ["phone0", "phone1"] },
      { type: "undo" },
    );
    expect(state.decisions).toEqual({ dup2: { status: "accepted" } });
    // 2. Undo on an empty history does nothing.
    expect(run({ type: "undo" })).toEqual(initialReview);
  });

  it("puts a decided suggestion back to pending with clear", () => {
    const state = run({ type: "accept", id: "phone0" }, { type: "clear", id: "phone0" });
    expect(state.decisions).toEqual({});
  });
});
