import type { ColumnInfo } from "@/lib/csv/infer";
import type { ReportItem } from "@/lib/csv/sanitize-structural";
import { Badge, Card } from "./ui";

/** What the reader fixed on its own. Everything here is plain text: React escapes it (T04). */
export function IngestionReport({ report }: { report: ReportItem[] }) {
  return (
    <Card title="Ingestion report" aside={<span className="text-xs text-zinc-500">Safe fixes, already applied</span>}>
      <ul className="space-y-1.5 text-sm">
        {report.map((item, i) => (
          <li key={i} className="flex flex-wrap items-baseline gap-x-2">
            <span>{item.message}</span>
            {item.count !== undefined && <Badge>{item.count}</Badge>}
            {item.columns && item.columns.length > 0 && (
              <span className="text-xs text-zinc-500">{item.columns.join(", ")}</span>
            )}
          </li>
        ))}
      </ul>
    </Card>
  );
}

export function ColumnTypes({ columns }: { columns: ColumnInfo[] }) {
  return (
    <Card title="Column types" aside={<span className="text-xs text-zinc-500">Inferred, with confidence</span>}>
      <ul className="grid grid-cols-1 gap-1.5 text-sm sm:grid-cols-2">
        {columns.map((c) => (
          <li key={c.index} className="flex items-center justify-between gap-2 rounded border border-zinc-100 px-2 py-1 dark:border-zinc-800">
            <span className="truncate font-mono text-xs" title={c.name}>{c.name}</span>
            <span className="flex items-center gap-2">
              <Badge tone="blue">{c.type}</Badge>
              <span className="w-10 text-right text-xs tabular-nums text-zinc-500">{Math.round(c.confidence * 100)}%</span>
            </span>
          </li>
        ))}
      </ul>
    </Card>
  );
}
