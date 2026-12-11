import { parsePhoneNumberFromString, type CountryCode } from "libphonenumber-js";
import { SCIENTIFIC } from "../csv/detect";

export type PhoneResult =
  | { kind: "ok"; value: string }
  | { kind: "no_country" }
  | { kind: "damaged" }
  | { kind: "invalid" };

/** The most common country among numbers written with a +code; null when there are none. */
export function inferCountry(values: string[]): CountryCode | null {
  const counts = new Map<CountryCode, number>();
  for (const v of values) {
    if (!v.trim().startsWith("+")) continue;
    const country = parsePhoneNumberFromString(v)?.country;
    if (country) counts.set(country, (counts.get(country) ?? 0) + 1);
  }
  let best: CountryCode | null = null;
  for (const [c, n] of counts) if (!best || n > counts.get(best)!) best = c;
  return best;
}

/** Parse one value to E.164 (with ";ext=" when present), given the column's default country. */
export function parsePhone(raw: string, country: CountryCode | null): PhoneResult {
  const v = raw.trim();
  if (SCIENTIFIC.test(v)) return { kind: "damaged" };
  const international = v.startsWith("+");
  if (!international && !country) return { kind: "no_country" };
  const phone = international ? parsePhoneNumberFromString(v) : parsePhoneNumberFromString(v, country!);
  if (!phone || !phone.isPossible()) return { kind: "invalid" };
  return { kind: "ok", value: phone.ext ? `${phone.number};ext=${phone.ext}` : phone.number };
}
