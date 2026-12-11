import { guardFile } from "./guard";
import { readCsv, type ReadOk } from "./read";
import { sanitizeStructure, type ReportItem, type Table } from "./sanitize-structural";
import { inferColumns, type ColumnInfo } from "./infer";

export type Ingested = {
  ok: true;
  /** The reader's output, kept unchanged: the raw file as parsed. */
  read: ReadOk;
  table: Table;
  report: ReportItem[];
  columns: ColumnInfo[];
};
export type IngestError = { ok: false; code: string; message: string };

/** Guard → read → structural sanitize → infer types. Runs in the browser; the file is never uploaded. */
export function ingest(bytes: Uint8Array): Ingested | IngestError {
  const guard = guardFile(bytes);
  if (!guard.ok) return guard;
  const read = readCsv(bytes);
  if (!read.ok) return read;
  const { table, report } = sanitizeStructure(read);
  return { ok: true, read, table, report, columns: inferColumns(table) };
}
