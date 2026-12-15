"use client";

import { useMemo, useReducer, useRef, useState } from "react";
import { ingest } from "@/lib/csv/ingest";
import { sanitizeValues } from "@/lib/values/sanitize-values";
import { runRules } from "@/lib/rules/rules";
import { mergeSuggestions } from "@/lib/suggestions/merge";
import type { Draft } from "@/lib/suggestions/types";
import { makeBatches, toDrafts } from "@/lib/ai/batches";
import type { Batch } from "@/lib/ai/schema";
import type { Finding } from "@/lib/ai/validate";
import { MODELS, PROVIDER_NAMES, type Provider } from "@/lib/ai/models";
import { applyReview, initialReview, reviewReducer } from "@/lib/review/review";
import { exportCsv } from "@/lib/export/export";
import { LIMITS, formatBytes } from "@/lib/limits";
import { messyCrmCsv } from "@/samples/messy-crm";
import { productCatalogBytes } from "@/samples/product-catalog";
import { AiPanel, type AiStatus } from "./ai-panel";
import { ColumnTypes, IngestionReport } from "./report";
import { SuggestionList } from "./suggestions";
import { Button, Card, Notice } from "./ui";

type Loaded = { name: string; bytes: Uint8Array };

const SAMPLES = [
  { name: "messy-crm-export.csv", label: "Messy CRM export", bytes: () => new TextEncoder().encode(messyCrmCsv) },
  { name: "product-catalog.csv", label: "Product catalog", bytes: productCatalogBytes },
];

async function suggest(provider: Provider, model: string, batch: Batch): Promise<{ findings: Finding[]; dropped: number }> {
  const res = await fetch("/api/suggest", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ provider, model, batch }),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(typeof json.message === "string" ? json.message : "The AI request failed.");
  return json;
}

export function CleanupApp({ providers }: { providers: Provider[] }) {
  const [file, setFile] = useState<Loaded | null>(null);
  const [aiDrafts, setAiDrafts] = useState<Draft[]>([]);
  const [aiStatus, setAiStatus] = useState<AiStatus>({ kind: "idle" });
  const [review, dispatch] = useReducer(reviewReducer, initialReview);
  const [exported, setExported] = useState<{ rows: number; neutralized: { row: number; column: string }[] } | null>(null);
  const input = useRef<HTMLInputElement>(null);

  const result = useMemo(() => (file ? ingest(file.bytes) : null), [file]);
  const ok = result?.ok ? result : null;
  const baseDrafts = useMemo(() => {
    if (!ok) return [];
    const sanitized = sanitizeValues(ok.table, ok.columns);
    return [...sanitized, ...runRules(ok.table, ok.columns, sanitized)];
  }, [ok]);
  const suggestions = useMemo(() => mergeSuggestions([...baseDrafts, ...aiDrafts]), [baseDrafts, aiDrafts]);
  const batches = useMemo(() => (ok ? makeBatches(ok.table, ok.columns) : []), [ok]);

  const load = (next: Loaded) => {
    setFile(next);
    setAiDrafts([]);
    setAiStatus({ kind: "idle" });
    setExported(null);
    dispatch({ type: "reset" });
  };

  const upload = async (f: File | undefined) => {
    if (!f) return;
    // The guard checks size and content; reading a huge file first would waste memory.
    const bytes = f.size > LIMITS.maxBytes ? new Uint8Array(LIMITS.maxBytes + 1) : new Uint8Array(await f.arrayBuffer());
    load({ name: f.name, bytes });
    if (input.current) input.current.value = "";
  };

  const runAi = async (provider: Provider, model: string) => {
    if (!ok) return;
    const label = `${PROVIDER_NAMES[provider]} ${MODELS[provider].find((m) => m.id === model)?.label ?? model}`;
    const drafts: Draft[] = [];
    let dropped = 0;
    for (let i = 0; i < batches.length; i++) {
      setAiStatus({ kind: "running", done: i, total: batches.length });
      try {
        const res = await suggest(provider, model, batches[i]);
        drafts.push(...toDrafts(res.findings, batches[i], ok.table));
        dropped += res.dropped;
      } catch (e) {
        setAiDrafts(drafts);
        setAiStatus({ kind: "error", message: `${e instanceof Error ? e.message : "The AI request failed."} Results so far are kept.` });
        return;
      }
    }
    setAiDrafts(drafts);
    setAiStatus({ kind: "done", found: drafts.length, dropped, label });
  };

  const download = () => {
    if (!ok || !file) return;
    const clean = applyReview(ok.table, suggestions, review.decisions);
    const out = exportCsv(clean, ok.read.delimiter);
    const url = URL.createObjectURL(new Blob([out.bytes as BlobPart], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = file.name.replace(/\.(csv|txt|tsv)$/i, "") + "-clean.csv";
    a.click();
    URL.revokeObjectURL(url);
    setExported({ rows: clean.rows.length, neutralized: out.neutralized });
  };

  return (
    <div className="flex flex-col gap-4">
      <Card title="1. Load a CSV">
        <div className="flex flex-wrap items-center gap-2">
          {SAMPLES.map((s) => (
            <Button key={s.name} onClick={() => load({ name: s.name, bytes: s.bytes() })}>{s.label}</Button>
          ))}
          <span className="text-sm text-zinc-500">or</span>
          <label className="inline-flex h-9 cursor-pointer items-center rounded-md border border-dashed border-zinc-400 px-3 text-sm hover:bg-zinc-50 dark:border-zinc-600 dark:hover:bg-zinc-900">
            Upload your own
            <input
              ref={input}
              type="file"
              accept=".csv,.tsv,.txt,text/csv"
              className="sr-only"
              data-testid="upload"
              onChange={(e) => upload(e.target.files?.[0])}
            />
          </label>
        </div>
        <p className="mt-2 text-xs text-zinc-500">
          Up to {formatBytes(LIMITS.maxBytes)}, {LIMITS.maxRows.toLocaleString("en-US")} rows and {LIMITS.maxColumns} columns. The file is read in
          your browser and never uploaded.
        </p>
        {file && (
          <p className="mt-2 text-sm" data-testid="file-summary">
            <span className="font-medium">{file.name}</span>
            {ok && (
              <span className="text-zinc-500">
                {" "}· {ok.table.rows.length} rows · {ok.table.headers.length} columns · {ok.read.encoding}
              </span>
            )}
          </p>
        )}
        {result && !result.ok && <div className="mt-3"><Notice tone="red">{result.message}</Notice></div>}
      </Card>

      {ok && (
        <>
          <div className="grid gap-4 lg:grid-cols-2">
            <IngestionReport report={ok.report} />
            <ColumnTypes columns={ok.columns} />
          </div>
          <AiPanel providers={providers} batches={batches} status={aiStatus} onRun={runAi} />
          <SuggestionList suggestions={suggestions} table={ok.table} review={review} dispatch={dispatch} />
          <Card title="Export">
            <div className="flex flex-wrap items-center gap-3">
              <Button variant="primary" onClick={download}>Download clean CSV</Button>
              <span className="text-sm text-zinc-500">
                Accepted and edited changes only. Same delimiter, UTF-8. Formula-like cells are neutralised.
              </span>
            </div>
            {exported && (
              <div className="mt-3" data-testid="export-report">
                <Notice tone="green">
                  Exported {exported.rows} rows.{" "}
                  {exported.neutralized.length === 0
                    ? "No cell needed neutralising."
                    : `Neutralised ${exported.neutralized.length} formula-like ${exported.neutralized.length === 1 ? "cell" : "cells"} with a leading ': ${exported.neutralized
                        .map((n) => (n.row === 0 ? `header ${n.column}` : `row ${n.row} ${n.column}`))
                        .join(", ")}.`}
                </Notice>
              </div>
            )}
          </Card>
        </>
      )}
    </div>
  );
}
