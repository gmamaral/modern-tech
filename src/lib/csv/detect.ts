// Recognisers shared by type inference and the value sanitizers.
// Every regex is anchored and has no nested unbounded quantifiers (ReDoS-safe, T08);
// inputs are also capped at LIMITS.maxCellChars before they get here.

export const CURRENCY_PREFIX = /^(?:R\$|US\$|\$|€|£|USD|BRL|EUR|GBP)\s?/i;
export const CURRENCY_SUFFIX = /\s?(?:R\$|\$|€|£|USD|BRL|EUR|GBP)$/i;
export const NUMBER_BODY = /^[+-]?(?:\d{1,3}(?:[.,\s]\d{3})+|\d+)(?:[.,]\d+)?$/;
export const SCIENTIFIC = /^[+-]?\d{1,20}(?:\.\d{1,20})?E[+-]?\d{1,3}$/i;

export const DATE_ISO =
  /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ]\d{1,2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/;
export const DATE_SLASH = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})$/;
export const DATE_DAY_MONTH_NAME = /^(\d{1,2})[ -]([A-Za-z]{3,9})\.?[ -](\d{2}|\d{4})$/;
export const DATE_MONTH_NAME_DAY = /^([A-Za-z]{3,9})\.? (\d{1,2}),? (\d{4})$/;
export const EXCEL_SERIAL = /^\d{1,5}$/;

export const EMAIL_LIKE = /^(?:mailto:)?[^\s@]{1,64}@[^\s@]{1,255}$/i;

export const PHONE_EXTENSION = /\s?(?:ext\.?|x|ramal|#)\s?(\d{1,6})$/i;
export const PHONE_BODY = /^\+?[\d\s().-]{6,24}$/;

export const BOOLEAN_TRUE = new Set(["yes", "y", "true", "t", "1", "sim", "s"]);
export const BOOLEAN_FALSE = new Set(["no", "n", "false", "f", "0", "não", "nao"]);

export const ID_VALUE = /^[A-Za-z0-9][\w.+-]{0,39}$/;

export const digitCount = (s: string) => {
  let n = 0;
  for (const ch of s) if (ch >= "0" && ch <= "9") n++;
  return n;
};

/** Strip currency, percent and accounting parentheses, leaving the numeric body. */
export function numericBody(value: string): string {
  let v = value.trim();
  if (v.startsWith("(") && v.endsWith(")")) v = v.slice(1, -1).trim();
  v = v.replace(CURRENCY_PREFIX, "").replace(CURRENCY_SUFFIX, "");
  if (v.endsWith("%")) v = v.slice(0, -1).trim();
  return v;
}

export const looksNumber = (v: string) => NUMBER_BODY.test(numericBody(v)) || SCIENTIFIC.test(v);

export const looksDate = (v: string) =>
  DATE_ISO.test(v) || DATE_SLASH.test(v) || DATE_DAY_MONTH_NAME.test(v) || DATE_MONTH_NAME_DAY.test(v);

export const looksEmail = (v: string) => EMAIL_LIKE.test(v);

export function looksPhone(v: string): boolean {
  const body = v.replace(PHONE_EXTENSION, "");
  const digits = digitCount(body);
  return PHONE_BODY.test(body) && digits >= 8 && digits <= 15;
}

export const isBooleanToken = (v: string) => {
  const k = v.toLowerCase();
  return BOOLEAN_TRUE.has(k) || BOOLEAN_FALSE.has(k);
};

/** Lower-case, accents removed: "São Paulo" and "sao paulo" share one key. */
export const foldKey = (v: string) =>
  v.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
