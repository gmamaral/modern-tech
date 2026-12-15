"use client";

import { useState } from "react";
import { MODELS, PROVIDER_NAMES, type Provider } from "@/lib/ai/models";
import type { Batch } from "@/lib/ai/schema";
import { Button, Card, Notice, selectClass } from "./ui";

export type AiStatus =
  | { kind: "idle" }
  | { kind: "running"; done: number; total: number }
  | { kind: "done"; found: number; dropped: number; label: string }
  | { kind: "error"; message: string };

/** The only step that sends data out. It names the provider and the columns before anything is sent (T15). */
export function AiPanel({
  providers,
  batches,
  status,
  onRun,
}: {
  providers: Provider[];
  batches: Batch[];
  status: AiStatus;
  onRun: (provider: Provider, model: string) => void;
}) {
  const [provider, setProvider] = useState<Provider | undefined>(providers[0]);
  const [model, setModel] = useState(provider ? MODELS[provider][0].id : "");

  if (!provider)
    return (
      <Card title="AI review">
        <Notice tone="amber">
          AI suggestions are off: this server has no AI key configured. The built-in checks still run, and they find
          formats, duplicates, placeholders, outliers, formulas and prompt injections.
        </Notice>
      </Card>
    );

  const rows = batches.reduce((n, b) => n + b.rows.length, 0);
  const columns = batches[0]?.columns.map((c) => c.name) ?? [];
  const label = `${PROVIDER_NAMES[provider]} (${MODELS[provider].find((m) => m.id === model)?.label ?? model})`;

  return (
    <Card title="AI review" aside={<span className="text-xs text-zinc-500">Near-duplicates, inconsistent values, suspicious records</span>}>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <select
          aria-label="AI provider"
          className={selectClass}
          value={provider}
          onChange={(e) => {
            const p = e.target.value as Provider;
            setProvider(p);
            setModel(MODELS[p][0].id);
          }}
        >
          {providers.map((p) => <option key={p} value={p}>{PROVIDER_NAMES[p]}</option>)}
        </select>
        <select aria-label="AI model" className={selectClass} value={model} onChange={(e) => setModel(e.target.value)}>
          {MODELS[provider].map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
        </select>
        <Button
          variant="primary"
          disabled={batches.length === 0 || status.kind === "running"}
          onClick={() => onRun(provider, model)}
        >
          Send to {PROVIDER_NAMES[provider]}
        </Button>
      </div>

      {batches.length === 0 ? (
        <p className="text-sm text-zinc-500">No text, category, email or phone columns: nothing for the AI to review.</p>
      ) : (
        <p className="text-sm text-zinc-600 dark:text-zinc-400" data-testid="ai-disclosure">
          This sends {rows} rows in {batches.length} {batches.length === 1 ? "batch" : "batches"} to {label}, with only these
          columns: {columns.join(", ")}. IDs, amounts and dates stay in your browser. Nothing is stored.
        </p>
      )}

      <div className="mt-3">
        {status.kind === "running" && <Notice tone="blue">Checking batch {status.done + 1} of {status.total}…</Notice>}
        {status.kind === "done" && (
          <Notice tone="violet">
            {status.label} found {status.found} {status.found === 1 ? "issue" : "issues"}
            {status.dropped > 0 && `; ${status.dropped} invalid or unsafe ${status.dropped === 1 ? "answer was" : "answers were"} dropped`}.
          </Notice>
        )}
        {status.kind === "error" && <Notice tone="red">{status.message}</Notice>}
      </div>
    </Card>
  );
}
