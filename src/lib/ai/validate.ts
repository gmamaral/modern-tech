import { AiOutputSchema, type Batch } from "./schema";
import { looksLikeInjection } from "../rules/rules";
import type { Action, IssueType } from "../suggestions/types";

export type Finding = {
  row: number;
  /** Index into batch.columns, or -1 for a whole-row finding. */
  column: number;
  issue: IssueType;
  action: Action;
  newValue: string | null;
  duplicateOf?: number;
  reason: string;
  confidence: number;
};

export type DropReason =
  | "not_json" | "bad_shape" | "row_out_of_batch" | "column_out_of_batch" | "no_change" | "unsafe_value";

export type Validated = { findings: Finding[]; dropped: number; reasons: DropReason[] };

const FORMULA = /^[=+\-@\t\r\n\uff1d\uff0b\uff0d\uff20]/;

/** Model output is untrusted data (T03): parse, validate strictly, keep only what fits this batch. */
export function validateAiOutput(text: string, batch: Batch): Validated {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { findings: [], dropped: 1, reasons: ["not_json"] };
  }
  const parsed = AiOutputSchema.safeParse(raw);
  if (!parsed.success) return { findings: [], dropped: 1, reasons: ["bad_shape"] };

  const rows = new Map(batch.rows.map((r) => [r.row, r.values]));
  const findings: Finding[] = [];
  const reasons: DropReason[] = [];

  for (const s of parsed.data.suggestions) {
    const values = rows.get(s.row);
    const column = batch.columns.findIndex((c) => c.name === s.column);
    if (!values) {
      reasons.push("row_out_of_batch");
      continue;
    }
    if (column < 0) {
      reasons.push("column_out_of_batch");
      continue;
    }
    const base = { row: s.row, reason: s.reason, confidence: s.confidence };

    if (s.issue === "near_duplicate") {
      const other = s.duplicate_of_row;
      if (other === null || other === s.row || !rows.has(other)) {
        reasons.push("row_out_of_batch");
        continue;
      }
      findings.push({ ...base, column: -1, issue: "near_duplicate", action: "delete_row", newValue: null, duplicateOf: other });
    } else if (s.issue === "suspicious") {
      findings.push({ ...base, column, issue: "suspicious", action: "flag", newValue: null });
    } else {
      if (s.new_value === null || s.new_value === values[column]) {
        reasons.push("no_change");
        continue;
      }
      if (FORMULA.test(s.new_value) || looksLikeInjection(s.new_value)) {
        reasons.push("unsafe_value");
        continue;
      }
      findings.push({ ...base, column, issue: "inconsistent", action: "set", newValue: s.new_value });
    }
  }
  return { findings, dropped: reasons.length, reasons };
}
