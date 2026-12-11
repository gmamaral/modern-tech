import { CURRENCY_PREFIX, CURRENCY_SUFFIX, NUMBER_BODY, SCIENTIFIC } from "../csv/detect";

export type Decimal = "," | ".";

export type NumberResult =
  | { kind: "ok"; value: string; currency?: string; percent?: boolean }
  | { kind: "ambiguous"; readings: [string, string] }
  | { kind: "invalid" };

/** Excel's ways of forcing text: a leading apostrophe or ="123". */
const stripTextGuard = (v: string) => {
  const formula = /^="([^"]{0,100})"$/.exec(v);
  if (formula) return formula[1];
  return v.startsWith("'") ? v.slice(1) : v;
};

type Parts = { negative: boolean; body: string; currency?: string; percent: boolean };

function split(raw: string): Parts | null {
  let v = stripTextGuard(raw.trim());
  let negative = false;
  if (v.startsWith("(") && v.endsWith(")")) {
    negative = true;
    v = v.slice(1, -1).trim();
  }
  const pre = CURRENCY_PREFIX.exec(v);
  const post = CURRENCY_SUFFIX.exec(v);
  const currency = (pre?.[0] ?? post?.[0])?.trim();
  v = v.replace(CURRENCY_PREFIX, "").replace(CURRENCY_SUFFIX, "");
  const percent = v.endsWith("%");
  if (percent) v = v.slice(0, -1).trim();
  if (v.startsWith("-")) {
    negative = !negative;
    v = v.slice(1);
  } else if (v.startsWith("+")) v = v.slice(1);
  return { negative, body: v, currency, percent };
}

const canonical = (negative: boolean, int: string, frac = "") => {
  const i = int.replace(/^0+(?=\d)/, "");
  const f = frac.replace(/0+$/, "");
  const n = f ? `${i}.${f}` : i;
  return negative && n !== "0" ? `-${n}` : n;
};

/** Which separator a single value proves is the decimal mark, if any. */
function decimalEvidence(body: string): Decimal | null {
  const dots = body.split(".").length - 1;
  const commas = body.split(",").length - 1;
  if (dots && commas) return body.lastIndexOf(",") > body.lastIndexOf(".") ? "," : ".";
  const sep = dots ? "." : commas ? "," : null;
  if (!sep) return null;
  if ((sep === "." ? dots : commas) > 1) return sep === "." ? "," : ".";
  const after = body.length - body.indexOf(sep) - 1;
  return after === 3 ? null : sep;
}

/** The column's decimal mark by majority of the values that prove one; null when none do. */
export function inferDecimal(values: string[]): Decimal | null {
  let comma = 0;
  let dot = 0;
  for (const v of values) {
    const p = split(v);
    const e = p && NUMBER_BODY.test(p.body) ? decimalEvidence(p.body) : null;
    if (e === ",") comma++;
    if (e === ".") dot++;
  }
  if (comma === dot) return null;
  return comma > dot ? "," : ".";
}

/** Parse one value as a number, given the column's decimal mark (null when unknown). */
export function parseNumber(raw: string, decimal: Decimal | null): NumberResult {
  const p = split(raw);
  if (!p) return { kind: "invalid" };
  const extra = { ...(p.currency ? { currency: p.currency } : {}), ...(p.percent ? { percent: true } : {}) };

  if (SCIENTIFIC.test(p.body)) {
    const n = Number(p.body);
    return Number.isFinite(n) ? { kind: "ok", value: String(p.negative ? -n : n), ...extra } : { kind: "invalid" };
  }
  if (!NUMBER_BODY.test(p.body)) return { kind: "invalid" };

  const body = p.body.replace(/\s/g, "");
  const evidence = decimalEvidence(body);
  const sep = body.includes(".") ? "." : body.includes(",") ? "," : null;
  const dec = evidence ?? decimal;

  if (!sep) return { kind: "ok", value: canonical(p.negative, body), ...extra };
  if (!dec) {
    // One separator followed by exactly three digits, and no column evidence: both readings are real.
    const [int, frac] = body.split(sep);
    return { kind: "ambiguous", readings: [canonical(p.negative, int + frac), canonical(p.negative, int, frac)] };
  }
  const thousands = dec === "," ? "." : ",";
  const [int, frac] = body.split(thousands).join("").split(dec);
  return { kind: "ok", value: canonical(p.negative, int, frac), ...extra };
}
