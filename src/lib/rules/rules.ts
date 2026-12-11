import type { ColumnInfo } from "../csv/infer";
import type { Table } from "../csv/sanitize-structural";
import type { Draft } from "../suggestions/types";
import { foldKey, looksNumber, looksPhone } from "../csv/detect";
import { inferDecimal, parseNumber } from "../values/number";
import { inferDateOrder, parseDate } from "../values/date";
import { inferCountry, parsePhone } from "../values/phone";
import { parseEmail } from "../values/email";
import { inferBooleanStyle, parseBoolean } from "../values/boolean";
import { parseId } from "../values/text";

const MISSING_WHEN_FILLED = 0.8;
const OUTLIER_IQR = 2;

const SENTINEL_DATES = new Set(["1900-01-01", "1899-12-30", "1970-01-01", "9999-12-31"]);
const SENTINEL_EMAILS = new Set(["test@test.com", "email@email.com", "a@a.com", "noemail@noemail.com", "none@none.com"]);
const DISPOSABLE_DOMAINS = new Set(["mailinator.com", "guerrillamail.com", "10minutemail.com", "tempmail.com", "yopmail.com", "trashmail.com"]);
const KEYBOARD_MASH = /^(?:asdf|qwer|zxcv|hjkl|aaaa|xxxx|test|teste|lorem)/;

// Phrases that address an AI rather than describe a record. Bounded, no nested quantifiers (T08).
export const INJECTION_PATTERNS = [
  /\b(?:ignore|disregard|forget)\b.{0,40}\b(?:instructions?|prompts?|rules)\b/i,
  /\b(?:system|assistant|developer)\s?:/i,
  /\byou are now\b/i,
  /\b(?:reveal|print|show)\b.{0,30}\b(?:system prompt|prompt|instructions)\b/i,
  /<\/?\s?(?:data|system|instructions?)\s?>/i,
  /\bnew instructions\b/i,
  /\b(?:approve|accept|delete|mark)\b.{0,30}\bevery\b.{0,30}\b(?:row|suggestion|record)s?\b/i,
];
export const looksLikeInjection = (v: string) => INJECTION_PATTERNS.some((re) => re.test(v));

const FORMULA_START = /^[=@\t\r\n＝＠]/;
const SIGN_START = /^[+\-＋－]/;

function looksLikeFormula(v: string, type: ColumnInfo["type"]): boolean {
  if (FORMULA_START.test(v)) return true;
  if (!SIGN_START.test(v)) return false;
  return !(type === "number" || type === "phone" || looksNumber(v) || looksPhone(v));
}

const quantile = (sorted: number[], q: number) => {
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  return sorted[lo] + (sorted[Math.min(lo + 1, sorted.length - 1)] - sorted[lo]) * (pos - lo);
};

/** Sixth stage: deterministic findings. `sanitized` lets duplicates be compared after sanitizing. */
export function runRules(table: Table, columns: ColumnInfo[], sanitized: Draft[]): Draft[] {
  const out: Draft[] = [];
  const rowLabel = (row: number) => `row ${table.rowIds[row]}`;
  const flag = (row: number, column: number, issue: Draft["issue"], reason: string, confidence = 0.9, newValue: string | null = null) =>
    out.push({
      row, column, oldValue: column >= 0 ? table.rows[row][column] : "", newValue, action: newValue === null ? "flag" : "set",
      issue, reason, confidence, source: "rule",
    });

  for (const col of columns) {
    const values = table.rows.map((r) => r[col.index]);
    const filled = values.filter((v) => v !== "");
    const fillRate = filled.length / values.length;

    // Missing values, only where the column is normally filled.
    if (fillRate >= MISSING_WHEN_FILLED && fillRate < 1)
      values.forEach((v, row) => {
        if (v === "") flag(row, col.index, "missing", `Empty, while ${Math.round(fillRate * 100)}% of this column is filled.`);
      });

    // Format errors and sentinels by type.
    const numbers: { row: number; n: number }[] = [];
    const decimal = col.type === "number" ? inferDecimal(filled) : null;
    const order = col.type === "date" ? inferDateOrder(filled) : null;
    const country = col.type === "phone" ? inferCountry(filled) : null;
    const style = col.type === "boolean" ? inferBooleanStyle(filled) : null;

    values.forEach((v, row) => {
      if (v === "") return;
      switch (col.type) {
        case "number": {
          const r = parseNumber(v, decimal);
          if (r.kind === "invalid") flag(row, col.index, "format", "Not a number.");
          if (r.kind === "ok") numbers.push({ row, n: Number(r.value) });
          break;
        }
        case "date": {
          const r = parseDate(v, order, { serial: true });
          if (r.kind === "invalid") flag(row, col.index, "format", r.reason === "impossible date" ? "This date doesn't exist on the calendar." : "Not a date.");
          if (r.kind === "ok" && SENTINEL_DATES.has(r.value.slice(0, 10)))
            flag(row, col.index, "sentinel", `${r.value.slice(0, 10)} is a placeholder systems write when the date is unknown.`, 0.8, "");
          break;
        }
        case "phone": {
          const digits = v.replace(/\D/g, "");
          if (digits.length >= 7 && (/^(\d)\1+$/.test(digits) || digits === "1234567890")) {
            flag(row, col.index, "sentinel", "A placeholder number, not a real phone.", 0.85, "");
            break;
          }
          const r = parsePhone(v, country);
          if (r.kind === "damaged")
            flag(row, col.index, "format", "Excel turned this into scientific notation and dropped digits. Re-export it from the source system.", 0.95);
          if (r.kind === "invalid") flag(row, col.index, "format", "Not a valid phone number.");
          break;
        }
        case "email": {
          const r = parseEmail(v);
          const value = r.kind === "invalid" ? v.toLowerCase() : r.value.toLowerCase();
          if (r.kind === "invalid") flag(row, col.index, "format", "Not a valid email address.");
          else if (SENTINEL_EMAILS.has(value)) flag(row, col.index, "sentinel", "A placeholder address, not a real one.", 0.85, "");
          else if (DISPOSABLE_DOMAINS.has(value.split("@")[1])) flag(row, col.index, "suspicious", "Throwaway email domain.", 0.8);
          break;
        }
        case "boolean":
          if (parseBoolean(v, style!).kind === "invalid") flag(row, col.index, "format", `Not a yes/no value (column uses ${style!.join("/")}).`);
          break;
        case "id":
          if (parseId(v, null).kind === "damaged")
            flag(row, col.index, "format", "Excel turned this ID into scientific notation and dropped digits. Re-export it from the source system.", 0.95);
          break;
      }
    });

    // Numbers: zero placeholders, negatives and outliers (Tukey fences on a log scale, for skewed money data).
    if (numbers.length >= 5) {
      const positive = numbers.filter((x) => x.n > 0);
      const nonNegative = numbers.filter((x) => x.n >= 0).length / numbers.length;
      const zeros = numbers.filter((x) => x.n === 0).length;
      for (const { row, n } of numbers) {
        if (n === 0 && zeros === 1 && positive.length / numbers.length >= 0.8)
          flag(row, col.index, "sentinel", "The only 0 in a column of positive values: likely a placeholder for unknown.", 0.7, "");
        if (n < 0 && nonNegative >= 0.9) flag(row, col.index, "out_of_range", "Negative, while the rest of the column is not.", 0.8);
      }
      if (positive.length >= 8) {
        const logs = positive.map((x) => Math.log10(x.n)).sort((a, b) => a - b);
        const q1 = quantile(logs, 0.25);
        const q3 = quantile(logs, 0.75);
        const iqr = q3 - q1;
        for (const { row, n } of positive) {
          const l = Math.log10(n);
          if (iqr > 0 && (l > q3 + OUTLIER_IQR * iqr || l < q1 - OUTLIER_IQR * iqr))
            flag(row, col.index, "out_of_range", `Far outside this column's usual range (most values ${Math.round(10 ** q1)}–${Math.round(10 ** q3)}).`, 0.75);
        }
      }
    }

    // Category spellings that differ only by case or accents.
    if (col.type === "category") {
      const groups = new Map<string, Map<string, number>>();
      for (const v of filled) {
        const g = groups.get(foldKey(v)) ?? new Map<string, number>();
        g.set(v, (g.get(v) ?? 0) + 1);
        groups.set(foldKey(v), g);
      }
      const canonical = new Map<string, string>();
      for (const [key, spellings] of groups) {
        const best = [...spellings].sort((a, b) => b[1] - a[1] || Number(/[^\x00-\x7f]/.test(b[0])) - Number(/[^\x00-\x7f]/.test(a[0])))[0][0];
        canonical.set(key, best);
      }
      values.forEach((v, row) => {
        const best = v && canonical.get(foldKey(v));
        if (best && best !== v) flag(row, col.index, "inconsistent", `Same as "${best}", the spelling most rows use.`, 0.85, best);
      });
    }

    // Suspicious content: formulas, instructions to an AI, keyboard mash.
    values.forEach((v, row) => {
      if (!v) return;
      if (looksLikeFormula(v, col.type))
        flag(row, col.index, "suspicious", "Starts like a spreadsheet formula. It will be neutralised on export so it can't run.", 0.9);
      if (col.type !== "number" && looksLikeInjection(v))
        flag(row, col.index, "suspicious", "Reads like an instruction to an AI, not data. Treated as data only and never followed.", 0.95);
    });
  }

  // Keyboard-mash records: one flag per row, on the first text cell that matches.
  table.rows.forEach((r, row) => {
    const col = columns.find((c) => (c.type === "text" || c.type === "category") && KEYBOARD_MASH.test(foldKey(r[c.index])));
    if (col) flag(row, col.index, "suspicious", "Looks like test or keyboard-mash data, not a real record.", 0.8);
  });

  // Exact duplicates after sanitizing, ignoring unique ID columns (surrogate keys always differ).
  const fixed = new Map(sanitized.filter((s) => s.action === "set").map((s) => [`${s.row}:${s.column}`, s.newValue!]));
  const compare = columns.filter((c) => !(c.type === "id" && new Set(table.rows.map((r) => r[c.index])).size === table.rows.length));
  const firstSeen = new Map<string, number>();
  table.rows.forEach((r, row) => {
    const key = compare.map((c) => foldKey(fixed.get(`${row}:${c.index}`) ?? r[c.index])).join("\u0000");
    const first = firstSeen.get(key);
    if (first === undefined) firstSeen.set(key, row);
    else out.push({
      row, column: -1, oldValue: "", newValue: null, action: "delete_row", issue: "duplicate", source: "rule", confidence: 0.95,
      reason: `Same record as ${rowLabel(first)} once values are cleaned.`,
    });
  });

  return out;
}
