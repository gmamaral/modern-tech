type Field = string | number | boolean;

// Codes like "row_out_of_batch,no_change" or a model id pass; anything that could be free text doesn't.
const SAFE_STRING = /^[\w.:/,-]{0,80}$/;

/** Structured server log with no cell data (T15): numbers, booleans and short codes only. */
export function logEvent(event: string, fields: Record<string, Field> = {}) {
  const safe: Record<string, Field> = { event };
  for (const [k, v] of Object.entries(fields)) safe[k] = typeof v === "string" && !SAFE_STRING.test(v) ? "[redacted]" : v;
  console.info(JSON.stringify(safe));
}
