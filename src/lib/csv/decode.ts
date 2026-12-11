export type Decoded = { text: string; encoding: "utf-8" | "windows-1252"; bomRemoved: boolean };

const hasUtf8Bom = (b: Uint8Array) => b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf;

/** Decode file bytes: strict UTF-8 first (BOM stripped), Windows-1252 when that fails. */
export function decodeBytes(bytes: Uint8Array): Decoded {
  const bomRemoved = hasUtf8Bom(bytes);
  const body = bomRemoved ? bytes.subarray(3) : bytes;
  try {
    const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(body);
    return { text, encoding: "utf-8", bomRemoved };
  } catch {
    return { text: decodeCp1252(body), encoding: "windows-1252", bomRemoved };
  }
}

// Windows-1252 maps 0x80–0x9F to these characters instead of C1 controls.
const CP1252_HIGH: Record<string, number> = {
  "€": 0x80, "‚": 0x82, "ƒ": 0x83, "„": 0x84, "…": 0x85, "†": 0x86, "‡": 0x87, "ˆ": 0x88,
  "‰": 0x89, "Š": 0x8a, "‹": 0x8b, "Œ": 0x8c, "Ž": 0x8e, "‘": 0x91, "’": 0x92, "“": 0x93,
  "”": 0x94, "•": 0x95, "–": 0x96, "—": 0x97, "˜": 0x98, "™": 0x99, "š": 0x9a, "›": 0x9b,
  "œ": 0x9c, "ž": 0x9e, "Ÿ": 0x9f,
};

const CP1252_TO_CHAR = new Map(Object.entries(CP1252_HIGH).map(([ch, b]) => [b, ch]));

// Our own table, not TextDecoder("windows-1252"): Node decodes 0x80–0x9F as Latin-1 C1 controls,
// browsers as “ ” € –. One table gives the same text in tests and in the browser.
function decodeCp1252(bytes: Uint8Array): string {
  let out = "";
  for (const b of bytes) out += CP1252_TO_CHAR.get(b) ?? String.fromCharCode(b);
  return out;
}

/** A UTF-8 lead byte (Â..ô) read as cp1252, followed by a continuation byte read as cp1252. */
const MOJIBAKE_MARKER =
  /[Â-ô][\u0080-¿ŒœŠšŸŽžƒˆ˜–—‘-‚“-„†-•…‰‹›€™]/;

function toCp1252Bytes(text: string): Uint8Array | null {
  const out = new Uint8Array(text.length);
  let i = 0;
  for (const ch of text) {
    const code = ch.codePointAt(0)!;
    const mapped = code <= 0xff && (code < 0x80 || code > 0x9f) ? code : CP1252_HIGH[ch];
    if (mapped === undefined) return null;
    out[i++] = mapped;
  }
  return out.subarray(0, i);
}

/**
 * Repair text whose UTF-8 bytes were once decoded as Windows-1252 ("SÃ£o" → "São").
 * Returns null when there is nothing to repair or the repair is not provably correct.
 */
export function repairMojibake(text: string): string | null {
  if (!MOJIBAKE_MARKER.test(text)) return null;
  const raw = toCp1252Bytes(text);
  if (!raw) return null;
  try {
    const fixed = new TextDecoder("utf-8", { fatal: true }).decode(raw);
    return fixed !== text ? fixed : null;
  } catch {
    return null;
  }
}
