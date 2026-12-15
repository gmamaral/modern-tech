import type { Table } from "../csv/sanitize-structural";
import type { IssueType, Source, Suggestion } from "../suggestions/types";

export type Decision = { status: "accepted" } | { status: "rejected" } | { status: "edited"; value: string };
export type Decisions = Record<string, Decision>;

export type ReviewState = { decisions: Decisions; history: Decisions[] };

export type ReviewAction =
  | { type: "accept"; id: string }
  | { type: "reject"; id: string }
  | { type: "edit"; id: string; value: string }
  | { type: "clear"; id: string }
  | { type: "acceptMany"; ids: string[] }
  | { type: "undo" }
  | { type: "reset" };

export const initialReview: ReviewState = { decisions: {}, history: [] };

const MAX_HISTORY = 200;

/** Seventh stage: a person's decisions, as a pure reducer with an undo stack. */
export function reviewReducer(state: ReviewState, action: ReviewAction): ReviewState {
  const commit = (decisions: Decisions): ReviewState => ({
    decisions,
    history: [...state.history, state.decisions].slice(-MAX_HISTORY),
  });

  switch (action.type) {
    case "accept":
      return commit({ ...state.decisions, [action.id]: { status: "accepted" } });
    case "reject":
      return commit({ ...state.decisions, [action.id]: { status: "rejected" } });
    case "edit":
      return commit({ ...state.decisions, [action.id]: { status: "edited", value: action.value } });
    case "clear":
      return commit(Object.fromEntries(Object.entries(state.decisions).filter(([id]) => id !== action.id)));
    case "acceptMany": {
      const next = { ...state.decisions };
      for (const id of action.ids) if (!next[id]) next[id] = { status: "accepted" };
      return commit(next);
    }
    case "undo":
      if (state.history.length === 0) return state;
      return { decisions: state.history.at(-1)!, history: state.history.slice(0, -1) };
    case "reset":
      return initialReview;
  }
}

export type Filter = { issue?: IssueType; source?: Source; minConfidence?: number };

export const matches = (s: Suggestion, f: Filter) =>
  (!f.issue || s.issue === f.issue) && (!f.source || s.source === f.source) && s.confidence >= (f.minConfidence ?? 0);

/**
 * Suggestions an accept-all may take: matching the filter, with a change to make, and not from the AI.
 * Flags and AI suggestions need a person: each one is accepted on its own click.
 */
export const matching = (suggestions: Suggestion[], f: Filter) =>
  suggestions.filter((s) => s.action !== "flag" && s.source !== "ai" && matches(s, f));

export type Counts = { found: number; fixed: number; rejected: number; kept: number; pending: number };

export function counts(suggestions: Suggestion[], state: ReviewState): Counts {
  const c: Counts = { found: suggestions.length, fixed: 0, rejected: 0, kept: 0, pending: 0 };
  for (const s of suggestions) {
    const d = state.decisions[s.id];
    if (!d) c.pending++;
    else if (d.status === "rejected") c.rejected++;
    else if (d.status === "edited" || s.action !== "flag") c.fixed++;
    else c.kept++;
  }
  return c;
}

/** The cleaned table: accepted and edited changes applied, accepted duplicate rows removed. Input untouched. */
export function applyReview(table: Table, suggestions: Suggestion[], decisions: Decisions): Table {
  const rows = table.rows.map((r) => [...r]);
  const drop = new Set<number>();
  for (const s of suggestions) {
    const d = decisions[s.id];
    if (!d || d.status === "rejected") continue;
    if (s.action === "delete_row") {
      if (d.status === "accepted") drop.add(s.row);
      continue;
    }
    if (s.column < 0) continue;
    if (d.status === "edited") rows[s.row][s.column] = d.value;
    else if (s.action === "set" && s.newValue !== null) rows[s.row][s.column] = s.newValue;
  }
  const keep = (_: unknown, i: number) => !drop.has(i);
  return { headers: [...table.headers], rows: rows.filter(keep), rowIds: table.rowIds.filter(keep) };
}
