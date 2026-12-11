import Papa from "papaparse";
import { LIMITS } from "../limits";
import { decodeBytes, type Decoded } from "./decode";

export type Delimiter = "," | ";" | "\t" | "|";
export type LineEnding = "CRLF" | "LF" | "CR" | "mixed" | "none";

export type ReadIssue = {
  code: "unbalanced_quote" | "too_few_fields" | "too_many_fields";
  /** 1-based data row (the header is row 0). */
  row: number;
  detail: string;
};

export type ReadOk = {
  ok: true;
  encoding: Decoded["encoding"];
  bomRemoved: boolean;
  lineEnding: LineEnding;
  delimiter: Delimiter;
  headers: string[];
  rows: string[][];
  issues: ReadIssue[];
};

export type ReadError = {
  ok: false;
  code: "empty" | "too_many_rows" | "too_many_columns" | "cell_too_long" | "timeout";
  message: string;
};

type Options = { now?: () => number; limits?: Partial<typeof LIMITS> };

const DELIMITERS: Delimiter[] = [",", ";", "\t", "|"];

function detectLineEnding(text: string): LineEnding {
  const crlf = (text.match(/\r\n/g) ?? []).length;
  const cr = (text.match(/\r(?!\n)/g) ?? []).length;
  const lf = (text.match(/(?<!\r)\n/g) ?? []).length;
  const kinds = [crlf && "CRLF", lf && "LF", cr && "CR"].filter(Boolean) as LineEnding[];
  if (kinds.length === 0) return "none";
  return kinds.length === 1 ? kinds[0] : "mixed";
}

function detectDelimiter(text: string): Delimiter {
  const preview = Papa.parse<string[]>(text, { preview: 20, delimitersToGuess: DELIMITERS });
  const found = preview.meta.delimiter as Delimiter;
  return DELIMITERS.includes(found) ? found : ",";
}

const isBlank = (row: string[]) => row.every((c) => c.trim() === "");

/** Second stage: bytes → decoded text → RFC 4180 rows, with limits, a time budget and a report. */
export function readCsv(bytes: Uint8Array, opts: Options = {}): ReadOk | ReadError {
  const limits = { ...LIMITS, ...opts.limits };
  const now = opts.now ?? (() => performance.now());

  const decoded = decodeBytes(bytes);
  const lineEnding = detectLineEnding(decoded.text);
  const text = decoded.text.replace(/\r\n?/g, "\n").replace(/\n$/, "");
  if (text.trim() === "") return { ok: false, code: "empty", message: "The file has no rows." };

  const delimiter = detectDelimiter(text);
  const raw: string[][] = [];
  const issues: ReadIssue[] = [];
  let failure: ReadError | null = null;
  const start = now();

  Papa.parse<string[]>(text, {
    delimiter,
    step: (result, parser) => {
      const fail = (code: ReadError["code"], message: string) => {
        failure = { ok: false, code, message };
        parser.abort();
      };
      const row = result.data;
      const index = raw.length;
      if (now() - start > limits.parseTimeMs)
        return fail("timeout", "The file took too long to read. Try a smaller or simpler file.");
      if (index > limits.maxRows)
        return fail("too_many_rows", `The file has more than ${limits.maxRows.toLocaleString("en-US")} rows.`);
      if (row.length > limits.maxColumns)
        return fail("too_many_columns", `The file has more than ${limits.maxColumns} columns.`);
      if (row.some((c) => c.length > limits.maxCellChars))
        return fail(
          "cell_too_long",
          `Row ${index} has a cell longer than ${limits.maxCellChars.toLocaleString("en-US")} characters. This is usually a quote that is never closed.`,
        );
      if (result.errors.some((e) => e.type === "Quotes"))
        issues.push({ code: "unbalanced_quote", row: index, detail: "A quote is opened and never closed." });
      raw.push(row);
    },
  });

  if (failure) return failure;

  const [header, ...body] = raw;
  const width = Math.max(header.length, ...body.map((r) => r.length));
  const headers = [...header, ...Array.from({ length: width - header.length }, (_, i) => `_extra_${i + 1}`)];

  const rows = body.map((r, i) => {
    if (!isBlank(r) && r.length !== header.length) {
      const tooFew = r.length < header.length;
      issues.push({
        code: tooFew ? "too_few_fields" : "too_many_fields",
        row: i + 1,
        detail: `Expected ${header.length} fields, found ${r.length}. ${tooFew ? "Padded with empty cells." : "Extra fields kept in _extra columns."}`,
      });
    }
    return r.length < width ? [...r, ...Array<string>(width - r.length).fill("")] : r;
  });

  issues.sort((a, b) => a.row - b.row);
  return { ok: true, encoding: decoded.encoding, bomRemoved: decoded.bomRemoved, lineEnding, delimiter, headers, rows, issues };
}
