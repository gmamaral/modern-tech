export type Source = "sanitize" | "rule" | "ai";

export type IssueType =
  | "format"
  | "ambiguous"
  | "missing"
  | "duplicate"
  | "near_duplicate"
  | "inconsistent"
  | "sentinel"
  | "out_of_range"
  | "suspicious";

/**
 * set: replace the cell with `newValue`.
 * flag: no automatic value; a person decides (or picks one of `alternatives` by editing).
 * delete_row: remove the whole row (duplicates).
 */
export type Action = "set" | "flag" | "delete_row";

export type Suggestion = {
  id: string;
  /** Index into table.rows. */
  row: number;
  /** Column index, or -1 for a whole-row suggestion. */
  column: number;
  oldValue: string;
  newValue: string | null;
  alternatives?: string[];
  action: Action;
  issue: IssueType;
  reason: string;
  /** 0–1. */
  confidence: number;
  source: Source;
};

export type Draft = Omit<Suggestion, "id">;

export const suggestionId = (s: Pick<Suggestion, "source" | "issue" | "row" | "column">) =>
  `${s.source}:${s.issue}:${s.row}:${s.column}`;
