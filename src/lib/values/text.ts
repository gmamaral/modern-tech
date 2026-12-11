import { SCIENTIFIC } from "../csv/detect";

const SMART: [RegExp, string][] = [
  [/[“”„‟″]/g, '"'],
  [/[‘’‚‛′]/g, "'"],
  [/[–—−]/g, "-"],
  [/…/g, "..."],
];

/** Plain quotes and dashes, single spaces. Null when the text is already clean. */
export function normalizeText(raw: string): string | null {
  let v = raw;
  for (const [re, plain] of SMART) v = v.replace(re, plain);
  v = v.replace(/ {2,}/g, " ");
  return v === raw ? null : v;
}

export type IdResult = { kind: "ok"; value: string } | { kind: "damaged" };

const unguard = (v: string) => /^="([^"]{0,100})"$/.exec(v)?.[1] ?? (v.startsWith("'") ? v.slice(1) : v);

/** The width most zero-padded IDs share, or null if the column never pads with zeros. */
export function padIdWidth(values: string[]): number | null {
  const widths = new Map<number, number>();
  for (const v of values) if (/^0\d{0,39}$/.test(v)) widths.set(v.length, (widths.get(v.length) ?? 0) + 1);
  let best: number | null = null;
  for (const [w, n] of widths) if (best === null || n > widths.get(best)!) best = w;
  return best;
}

export function parseId(raw: string, width: number | null): IdResult {
  const v = unguard(raw.trim());
  if (SCIENTIFIC.test(v)) return { kind: "damaged" };
  if (width && /^\d{1,40}$/.test(v) && v.length < width) return { kind: "ok", value: v.padStart(width, "0") };
  return { kind: "ok", value: v };
}
