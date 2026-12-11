import { suggestionId, type Draft, type Source, type Suggestion } from "./types";

// Deterministic findings win over the model: they are cheaper, testable and can't be prompt-injected.
const PRIORITY: Record<Source, number> = { rule: 0, sanitize: 1, ai: 2 };

/** One suggestion per cell (or per row for whole-row ones), chosen by source, then confidence. */
export function mergeSuggestions(drafts: Draft[]): Suggestion[] {
  const best = new Map<string, Draft>();
  for (const d of drafts) {
    const key = `${d.row}:${d.column}`;
    const current = best.get(key);
    if (!current || PRIORITY[d.source] < PRIORITY[current.source] ||
        (d.source === current.source && d.confidence > current.confidence))
      best.set(key, d);
  }
  return [...best.values()]
    .sort((a, b) => a.row - b.row || a.column - b.column)
    .map((d) => ({ ...d, id: suggestionId(d) }));
}
