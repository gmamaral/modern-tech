// Calls the real providers. Off by default: run with `LIVE_AI=1 npx vitest run src/lib/ai/live.test.ts`.
import { describe, expect, it } from "vitest";
import { existsSync, writeFileSync } from "node:fs";
import { ingest } from "../csv/ingest";
import { sanitizeValues } from "../values/sanitize-values";
import { runRules } from "../rules/rules";
import { mergeSuggestions } from "../suggestions/merge";
import { makeBatches, toDrafts } from "./batches";
import { runBatch } from "./run";
import { defaultModel, type Provider } from "./models";
import { messyCrmCsv } from "@/samples/messy-crm";
import { productCatalogBytes } from "@/samples/product-catalog";

const live = process.env.LIVE_AI === "1";
// Not @next/env: its loadEnvConfig skips .env.local when NODE_ENV is "test", which Vitest sets.
if (live && existsSync(".env.local")) process.loadEnvFile(".env.local");

const samples = [
  ["Messy CRM export", new TextEncoder().encode(messyCrmCsv)],
  ["Product catalog", productCatalogBytes()],
] as const;

describe.runIf(live)("live AI on the samples", async () => {
  const { availableProviders, callModel } = await import("./providers");
  const report: string[] = [];

  for (const provider of availableProviders() as Provider[]) {
    for (const [name, bytes] of samples) {
      it(`${provider}: ${name} gets valid AI findings and the injection cell stays flagged`, async () => {
        // 1. Run the whole pipeline, then send the batches to the real model.
        const data = ingest(bytes);
        if (!data.ok) throw new Error(data.code);
        const sanitized = sanitizeValues(data.table, data.columns);
        const rules = runRules(data.table, data.columns, sanitized);
        const model = defaultModel(provider);
        const ai = [];
        let dropped = 0;
        const reasons: string[] = [];
        for (const batch of makeBatches(data.table, data.columns)) {
          const out = await runBatch(batch, { provider, model }, callModel);
          dropped += out.dropped;
          reasons.push(...out.reasons);
          ai.push(...toDrafts(out.findings, batch, data.table));
        }
        const merged = mergeSuggestions([...sanitized, ...rules, ...ai]);
        // 2. The model found something, and everything it returned was inside its batch.
        expect(ai.length).toBeGreaterThan(0);
        // 3. The injection cell is flagged suspicious by the rule, whatever the model did.
        expect(merged.some((s) => s.issue === "suspicious" && /instruction/i.test(s.reason))).toBe(true);

        report.push(`\n## ${provider} ${model}: ${name} (${ai.length} AI findings, ${dropped} dropped ${reasons.join(",")})`);
        for (const s of ai) {
          const col = s.column < 0 ? "(row)" : data.table.headers[s.column];
          report.push(`- row ${data.table.rowIds[s.row]} ${col} [${s.issue} ${s.confidence}] "${s.oldValue}" -> ${s.newValue === null ? "(flag)" : `"${s.newValue}"`}: ${s.reason}`);
        }
        const kept = merged.filter((s) => s.source === "ai").length;
        report.push(`  kept after merge: ${kept} of ${ai.length}`);
        writeFileSync(process.env.LIVE_AI_REPORT ?? "/dev/null", report.join("\n"));
      }, 120_000);
    }
  }
});
