import type { Table } from "./sanitize-structural";
import {
  EXCEL_SERIAL, ID_VALUE, SCIENTIFIC, foldKey, isBooleanToken, looksDate, looksEmail, looksNumber, looksPhone,
} from "./detect";

export type ColumnType = "email" | "phone" | "date" | "number" | "boolean" | "id" | "category" | "text";

export type ColumnInfo = {
  index: number;
  name: string;
  type: ColumnType;
  /** Share of non-empty values that fit the type, 0–1. */
  confidence: number;
  filled: number;
};

const HINTS: Partial<Record<ColumnType, RegExp>> = {
  email: /e-?mail/,
  phone: /phone|tel|mobile|cell|celular|fone|whatsapp/,
  date: /date|data|_at$|_on$|birth|signup|created|updated|launch|day$/,
  number: /price|amount|value|valor|total|qty|quantity|stock|weight|cost|discount|preco|preço|age|count|score/,
  boolean: /^is_|^has_|active|ativo|vip|enabled|flag|subscribed|opt_?in/,
  id: /(?:^|[^a-z])(?:id|sku|code|cep|zip|postal|barcode|ean|gtin|upc)(?:$|[^a-z])/,
  category: /status|categor|type|tipo|city|cidade|state|estado|country|pais|país|segment|brand|marca|region|tier|plan/,
};

const HINT_BONUS = 0.2;
const MIN_SHARE = 0.6;
// When two types score the same, the more specific one wins (1/0 is boolean before number).
const PRIORITY = ["boolean", "id", "email", "date", "phone", "number"] as const satisfies readonly ColumnType[];
type Scored = (typeof PRIORITY)[number];

const share = (values: string[], test: (v: string) => boolean) => values.filter(test).length / values.length;
const round = (n: number) => Math.round(n * 100) / 100;

function scores(header: string, values: string[]): Record<Scored, number> {
  const hinted = (t: ColumnType) => HINTS[t]?.test(header) ?? false;
  const onlyDigits01 = values.every((v) => v === "0" || v === "1");
  const leadingZeroIds =
    values.every((v) => /^\d{1,40}$/.test(v)) &&
    values.some((v) => v.length > 1 && v.startsWith("0")) &&
    new Set(values).size / values.length >= 0.9;

  return {
    boolean: onlyDigits01 && !hinted("boolean") ? 0 : share(values, isBooleanToken),
    id: hinted("id") || leadingZeroIds ? share(values, (v) => ID_VALUE.test(v)) : 0,
    email: share(values, looksEmail),
    date: share(values, (v) => looksDate(v) || (hinted("date") && EXCEL_SERIAL.test(v) && +v > 0 && +v < 60000)),
    phone: share(values, (v) => looksPhone(v) || (hinted("phone") && SCIENTIFIC.test(v))),
    number: share(values, looksNumber),
  };
}

/** Fourth stage: one type per column from its sanitized values, with a confidence. */
export function inferColumns(table: Table): ColumnInfo[] {
  return table.headers.map((name, index) => {
    const values = table.rows.map((r) => r[index]).filter((v) => v !== "");
    const base = { index, name, filled: values.length };
    if (values.length === 0) return { ...base, type: "text", confidence: 0 };

    const header = name.toLowerCase();
    const s = scores(header, values);
    const ranked = PRIORITY.filter((t) => s[t] >= MIN_SHARE)
      .map((t) => ({ t, rank: s[t] + (HINTS[t]?.test(header) ? HINT_BONUS : 0) }))
      .sort((a, b) => b.rank - a.rank || PRIORITY.indexOf(a.t) - PRIORITY.indexOf(b.t));
    if (ranked.length) return { ...base, type: ranked[0].t, confidence: round(s[ranked[0].t]) };

    const distinct = new Set(values.map(foldKey)).size / values.length;
    const best = Math.max(...Object.values(s));
    if (HINTS.category!.test(header) || distinct <= 0.5)
      return { ...base, type: "category", confidence: round(Math.max(1 - distinct, HINTS.category!.test(header) ? 0.8 : 0)) };
    return { ...base, type: "text", confidence: round(1 - best) };
  });
}
