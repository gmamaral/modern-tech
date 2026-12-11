import { LIMITS, formatBytes } from "../limits";

export type GuardResult =
  | { ok: true }
  | { ok: false; code: "empty" | "too_large" | "compressed" | "binary"; message: string };

const COMPRESSED: number[][] = [
  [0x50, 0x4b, 0x03, 0x04], // zip, xlsx, docx
  [0x50, 0x4b, 0x05, 0x06], // empty zip
  [0x1f, 0x8b], // gzip
  [0x42, 0x5a, 0x68], // bzip2
  [0xfd, 0x37, 0x7a, 0x58, 0x5a], // xz
  [0x37, 0x7a, 0xbc, 0xaf], // 7z
  [0x52, 0x61, 0x72, 0x21], // rar
];

const BINARY: number[][] = [
  [0x25, 0x50, 0x44, 0x46], // %PDF
  [0x89, 0x50, 0x4e, 0x47], // png
  [0xff, 0xd8, 0xff], // jpeg
  [0x47, 0x49, 0x46, 0x38], // gif
  [0x4d, 0x5a], // MZ: windows executable
  [0x7f, 0x45, 0x4c, 0x46], // ELF
  [0xd0, 0xcf, 0x11, 0xe0], // old .xls (OLE)
];

const startsWith = (bytes: Uint8Array, sig: number[]) => sig.every((b, i) => bytes[i] === b);

const SNIFF_BYTES = 8192;

/** Control bytes other than tab, LF, CR and form feed: never present in a real CSV. */
const isControl = (b: number) => b < 0x20 && b !== 0x09 && b !== 0x0a && b !== 0x0d && b !== 0x0c;

const looksBinary = (bytes: Uint8Array) => {
  const head = bytes.subarray(0, SNIFF_BYTES);
  let control = 0;
  for (const b of head) {
    if (b === 0) return true;
    if (isControl(b)) control++;
  }
  return control / head.length > 0.1;
};

const reject = (code: Exclude<GuardResult, { ok: true }>["code"], message: string): GuardResult => ({
  ok: false,
  code,
  message,
});

/** First stage: size and content-type checks on the raw bytes, before any parsing. */
export function guardFile(bytes: Uint8Array): GuardResult {
  if (bytes.length === 0) return reject("empty", "The file is empty.");
  if (bytes.length > LIMITS.maxBytes)
    return reject("too_large", `The file is larger than ${formatBytes(LIMITS.maxBytes)}. Split it and try again.`);
  if (COMPRESSED.some((sig) => startsWith(bytes, sig)))
    return reject("compressed", "This looks like a binary or compressed file (zip, xlsx, gzip), not a CSV. Export it as CSV and try again.");
  if (BINARY.some((sig) => startsWith(bytes, sig)) || looksBinary(bytes))
    return reject("binary", "This looks like a binary or compressed file, not a CSV.");
  return { ok: true };
}
