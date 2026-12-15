"use client";

import { useMemo, useState, type Dispatch } from "react";
import type { Table } from "@/lib/csv/sanitize-structural";
import type { IssueType, Source, Suggestion } from "@/lib/suggestions/types";
import { counts, matches, matching, type Decision, type ReviewAction, type ReviewState } from "@/lib/review/review";
import { Badge, Button, Card, cn, selectClass, type Tone } from "./ui";

const SOURCE_TONE: Record<Source, Tone> = { sanitize: "blue", rule: "amber", ai: "violet" };
const SOURCE_LABEL: Record<Source, string> = { sanitize: "sanitize", rule: "rule", ai: "AI" };
const ISSUE_LABEL: Record<IssueType, string> = {
  format: "format",
  ambiguous: "ambiguous",
  missing: "missing",
  duplicate: "duplicate",
  near_duplicate: "near duplicate",
  inconsistent: "inconsistent",
  sentinel: "placeholder",
  out_of_range: "out of range",
  suspicious: "suspicious",
};
const PAGE = 100;

type Status = "all" | "pending" | "decided";

/** A value as text, with empty shown as a label. Never HTML (T04). */
function Value({ value, className }: { value: string; className?: string }) {
  if (value === "") return <span className={cn("italic text-zinc-400", className)}>(empty)</span>;
  return (
    <span className={cn("break-all font-mono text-xs", className)} title={value.length > 80 ? value : undefined}>
      {value.length > 80 ? value.slice(0, 80) + "…" : value}
    </span>
  );
}

function Change({ s, table }: { s: Suggestion; table: Table }) {
  if (s.action === "delete_row") return <span className="text-sm text-red-700 dark:text-red-400">Remove row</span>;
  if (s.action === "flag")
    return (
      <span className="flex flex-col gap-0.5">
        <Value value={s.oldValue} />
        <span className="text-xs text-amber-700 dark:text-amber-400">needs a decision</span>
      </span>
    );
  return (
    <span className="flex flex-col gap-0.5" aria-label={`${table.headers[s.column]}: change`}>
      <Value value={s.oldValue} className="text-red-700 line-through decoration-red-400 dark:text-red-400" />
      <Value value={s.newValue ?? ""} className="text-green-700 dark:text-green-400" />
    </span>
  );
}

function DecisionLabel({ d }: { d: Decision }) {
  if (d.status === "accepted") return <Badge tone="green">accepted</Badge>;
  if (d.status === "rejected") return <Badge tone="red">rejected</Badge>;
  return (
    <span className="flex items-center gap-1">
      <Badge tone="green">edited</Badge>
      <Value value={d.value} />
    </span>
  );
}

function Row({ s, table, decision, dispatch }: { s: Suggestion; table: Table; decision?: Decision; dispatch: Dispatch<ReviewAction> }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(s.newValue ?? s.oldValue);
  const column = s.column < 0 ? "whole row" : table.headers[s.column];

  return (
    <li className="grid grid-cols-1 gap-2 border-b border-zinc-100 py-3 text-sm last:border-0 md:grid-cols-[4.5rem_9rem_minmax(0,1fr)_minmax(0,1.3fr)_minmax(0,15rem)] md:items-start dark:border-zinc-800" data-testid="suggestion">
      <span className="text-xs text-zinc-500">row {table.rowIds[s.row]}</span>
      <span className="truncate font-mono text-xs" title={column}>{column}</span>
      <Change s={s} table={table} />
      <span className="flex flex-col gap-1">
        <span className="flex flex-wrap items-center gap-1">
          <Badge>{ISSUE_LABEL[s.issue]}</Badge>
          <Badge tone={SOURCE_TONE[s.source]}>{SOURCE_LABEL[s.source]}</Badge>
          <span className="text-xs tabular-nums text-zinc-500">{Math.round(s.confidence * 100)}%</span>
        </span>
        <span className="text-xs text-zinc-600 dark:text-zinc-400">{s.reason}</span>
      </span>
      <span className="flex flex-wrap items-center gap-1 md:justify-end">
        {decision ? (
          <>
            <DecisionLabel d={decision} />
            <Button size="sm" variant="ghost" onClick={() => dispatch({ type: "clear", id: s.id })}>Change</Button>
          </>
        ) : editing ? (
          <form
            className="flex items-center gap-1"
            onSubmit={(e) => {
              e.preventDefault();
              dispatch({ type: "edit", id: s.id, value: draft });
              setEditing(false);
            }}
          >
            <input
              aria-label="New value"
              className="h-7 w-40 rounded border border-zinc-300 px-1.5 font-mono text-xs dark:border-zinc-700 dark:bg-zinc-900"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              autoFocus
            />
            <Button size="sm" variant="primary" type="submit">Save</Button>
            <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>Cancel</Button>
          </form>
        ) : (
          <>
            {s.alternatives?.map((alt) => (
              <Button key={alt} size="sm" onClick={() => dispatch({ type: "edit", id: s.id, value: alt })}>Use {alt}</Button>
            ))}
            <Button size="sm" variant="primary" onClick={() => dispatch({ type: "accept", id: s.id })}>
              {s.action === "flag" ? "Keep" : "Accept"}
            </Button>
            <Button size="sm" variant="danger" onClick={() => dispatch({ type: "reject", id: s.id })}>Reject</Button>
            {s.action !== "delete_row" && <Button size="sm" variant="ghost" onClick={() => setEditing(true)}>Edit</Button>}
          </>
        )}
      </span>
    </li>
  );
}

export function SuggestionList({
  suggestions,
  table,
  review,
  dispatch,
}: {
  suggestions: Suggestion[];
  table: Table;
  review: ReviewState;
  dispatch: Dispatch<ReviewAction>;
}) {
  const [issue, setIssue] = useState<IssueType | "">("");
  const [source, setSource] = useState<Source | "">("");
  const [minConfidence, setMinConfidence] = useState(0);
  const [status, setStatus] = useState<Status>("all");
  const [limit, setLimit] = useState(PAGE);

  const filter = { issue: issue || undefined, source: source || undefined, minConfidence };
  const shown = useMemo(
    () =>
      suggestions.filter(
        (s) =>
          matches(s, filter) &&
          (status === "all" || (status === "pending") === !review.decisions[s.id]),
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [suggestions, issue, source, minConfidence, status, review.decisions],
  );
  const acceptable = matching(shown, {}).filter((s) => !review.decisions[s.id]);
  const c = counts(suggestions, review);
  const issues = [...new Set(suggestions.map((s) => s.issue))];
  const sources = [...new Set(suggestions.map((s) => s.source))];

  return (
    <Card
      title="Suggestions"
      aside={
        <p className="flex flex-wrap gap-3 text-sm tabular-nums" data-testid="counter">
          <span><strong>{c.found}</strong> found</span>
          <span className="text-green-700 dark:text-green-400"><strong>{c.fixed}</strong> fixed</span>
          <span><strong>{c.kept}</strong> kept</span>
          <span className="text-red-700 dark:text-red-400"><strong>{c.rejected}</strong> rejected</span>
          <span className="text-zinc-500"><strong>{c.pending}</strong> pending</span>
        </p>
      }
    >
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <select aria-label="Issue type" className={selectClass} value={issue} onChange={(e) => setIssue(e.target.value as IssueType | "")}>
          <option value="">All issues</option>
          {issues.map((i) => <option key={i} value={i}>{ISSUE_LABEL[i]}</option>)}
        </select>
        <select aria-label="Source" className={selectClass} value={source} onChange={(e) => setSource(e.target.value as Source | "")}>
          <option value="">All sources</option>
          {sources.map((s) => <option key={s} value={s}>{SOURCE_LABEL[s]}</option>)}
        </select>
        <select aria-label="Minimum confidence" className={selectClass} value={minConfidence} onChange={(e) => setMinConfidence(Number(e.target.value))}>
          <option value={0}>Any confidence</option>
          <option value={0.5}>50% and up</option>
          <option value={0.7}>70% and up</option>
          <option value={0.9}>90% and up</option>
        </select>
        <select aria-label="Status" className={selectClass} value={status} onChange={(e) => setStatus(e.target.value as Status)}>
          <option value="all">All</option>
          <option value="pending">Pending</option>
          <option value="decided">Decided</option>
        </select>
        <span className="flex-1" />
        <Button
          variant="primary"
          disabled={acceptable.length === 0}
          onClick={() => dispatch({ type: "acceptMany", ids: acceptable.map((s) => s.id) })}
        >
          Accept {acceptable.length} shown
        </Button>
        <Button disabled={review.history.length === 0} onClick={() => dispatch({ type: "undo" })}>Undo</Button>
      </div>
      <p className="mb-2 text-xs text-zinc-500">
        Accept all skips flags and AI suggestions: those need a person. Nothing changes until you accept it.
      </p>

      {shown.length === 0 ? (
        <p className="py-6 text-center text-sm text-zinc-500">No suggestions match these filters.</p>
      ) : (
        <ul>
          {shown.slice(0, limit).map((s) => (
            <Row key={s.id} s={s} table={table} decision={review.decisions[s.id]} dispatch={dispatch} />
          ))}
        </ul>
      )}
      {shown.length > limit && (
        <div className="pt-3 text-center">
          <Button onClick={() => setLimit(limit + PAGE)}>Show {Math.min(PAGE, shown.length - limit)} more</Button>
        </div>
      )}
    </Card>
  );
}
