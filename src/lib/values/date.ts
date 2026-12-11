import { DATE_DAY_MONTH_NAME, DATE_ISO, DATE_MONTH_NAME_DAY, DATE_SLASH, EXCEL_SERIAL } from "../csv/detect";

export type DateOrder = "DMY" | "MDY";

export type DateResult =
  | { kind: "ok"; value: string; note?: string }
  | { kind: "ambiguous"; readings: [string, string] }
  | { kind: "invalid"; reason: "not a date" | "impossible date" };

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, fev: 2, mar: 3, apr: 4, abr: 4, may: 5, mai: 5, jun: 6, jul: 7, aug: 8, ago: 8,
  sep: 9, set: 9, oct: 10, out: 10, nov: 11, dec: 12, dez: 12,
};
const monthNumber = (name: string) => MONTHS[name.slice(0, 3).toLowerCase()];

const isLeap = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
const daysIn = (y: number, m: number) => [31, isLeap(y) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1];
const valid = (y: number, m: number, d: number) => m >= 1 && m <= 12 && d >= 1 && d <= daysIn(y, m);
const pad = (n: number) => String(n).padStart(2, "0");
const iso = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;

const TWO_DIGIT_PIVOT = 50;
function fullYear(y: string): { year: number; note?: string } {
  if (y.length === 4) return { year: +y };
  const n = +y;
  const year = n < TWO_DIGIT_PIVOT ? 2000 + n : 1900 + n;
  return { year, note: `two-digit year read as ${year} (00–49 → 2000s, 50–99 → 1900s)` };
}

/** The column's order by majority of values that prove one (a part over 12); null without evidence. */
export function inferDateOrder(values: string[]): DateOrder | null {
  let dmy = 0;
  let mdy = 0;
  for (const v of values) {
    const m = DATE_SLASH.exec(v);
    if (!m) continue;
    if (+m[1] > 12 && +m[2] <= 12) dmy++;
    if (+m[2] > 12 && +m[1] <= 12) mdy++;
  }
  if (dmy === mdy) return null;
  return dmy > mdy ? "DMY" : "MDY";
}

// Day 0 of Excel's 1900 system, shifted one day to absorb its fake 29 Feb 1900.
const EXCEL_EPOCH = Date.UTC(1899, 11, 30);
const MS_PER_DAY = 86_400_000;

/** Parse one value as a date, given the column's order (null when unknown). */
export function parseDate(raw: string, order: DateOrder | null, opts: { serial?: boolean } = {}): DateResult {
  const v = raw.trim();
  const impossible = { kind: "invalid", reason: "impossible date" } as const;

  const isoMatch = DATE_ISO.exec(v);
  if (isoMatch) {
    const [y, m, d] = [+isoMatch[1], +isoMatch[2], +isoMatch[3]];
    if (!valid(y, m, d)) return impossible;
    return { kind: "ok", value: v.length > 10 ? v : iso(y, m, d) };
  }

  const slash = DATE_SLASH.exec(v);
  if (slash) {
    const [a, b] = [+slash[1], +slash[2]];
    const { year, note } = fullYear(slash[3]);
    const dmy = valid(year, b, a) ? iso(year, b, a) : null;
    const mdy = valid(year, a, b) ? iso(year, a, b) : null;
    const done = (value: string, extra?: string) => {
      const notes = [note, extra].filter(Boolean).join("; ");
      return notes ? { kind: "ok" as const, value, note: notes } : { kind: "ok" as const, value };
    };
    if (!dmy && !mdy) return impossible;
    if (dmy && mdy) {
      if (dmy === mdy) return done(dmy);
      if (order === "DMY") return done(dmy);
      if (order === "MDY") return done(mdy);
      return { kind: "ambiguous", readings: [dmy, mdy] };
    }
    // Only one reading is a real date (e.g. 13/03 can only be day-first): use it, and say so
    // when it contradicts the rest of the column.
    const only = (dmy ?? mdy)!;
    const onlyOrder: DateOrder = dmy ? "DMY" : "MDY";
    const against = order && order !== onlyOrder;
    return done(only, against ? `only valid as ${onlyOrder === "DMY" ? "day-first" : "month-first"}, unlike the rest of the column` : undefined);
  }

  const dayName = DATE_DAY_MONTH_NAME.exec(v);
  const nameDay = DATE_MONTH_NAME_DAY.exec(v);
  if (dayName || nameDay) {
    const [d, mName, y] = dayName ? [+dayName[1], dayName[2], dayName[3]] : [+nameDay![2], nameDay![1], nameDay![3]];
    const m = monthNumber(mName);
    if (!m) return { kind: "invalid", reason: "not a date" };
    const { year, note } = fullYear(y);
    if (!valid(year, m, d)) return impossible;
    return note ? { kind: "ok", value: iso(year, m, d), note } : { kind: "ok", value: iso(year, m, d) };
  }

  if (opts.serial && EXCEL_SERIAL.test(v) && +v > 60) {
    const date = new Date(EXCEL_EPOCH + +v * MS_PER_DAY);
    return {
      kind: "ok",
      value: iso(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate()),
      note: `Excel serial date ${v}`,
    };
  }

  return { kind: "invalid", reason: "not a date" };
}
