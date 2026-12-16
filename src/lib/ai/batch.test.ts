import { describe, expect, it, vi } from "vitest";
import { makeBatches, toDrafts } from "./batches";
import { SYSTEM_PROMPT, buildUserMessage } from "./prompt";
import { runBatch } from "./run";
import { ingest, type Ingested } from "../csv/ingest";
import { messyCrmCsv } from "@/samples/messy-crm";
import { LIMITS } from "../limits";
import { threats } from "@/test/fixtures";
import { sanitizeValues } from "../values/sanitize-values";
import { runRules } from "../rules/rules";

const load = (b: Uint8Array): Ingested => {
  const r = ingest(b);
  if (!r.ok) throw new Error(r.code);
  return r;
};
const crm = load(new TextEncoder().encode(messyCrmCsv));

describe("batches: only the minimum goes to the model (T15)", () => {
  it("T15 sends text-like columns only, never IDs, amounts or dates", () => {
    // 1. Fuzzy checks need names, companies, cities, emails and phones, not money or IDs.
    const [first] = makeBatches(crm.table, crm.columns);
    // 2. So those are the only columns that leave the browser.
    expect(first.columns.map((c) => c.name)).toEqual(["full_name", "company", "email", "phone", "city", "status", "notes"]);
  });

  it("T15 caps rows per batch and batches per file", () => {
    // 1. A file with 600 rows makes batches of at most 25 rows, and at most 20 batches.
    const big = {
      headers: ["name"],
      rows: Array.from({ length: 600 }, (_, i) => [`n${i}`]),
      rowIds: Array.from({ length: 600 }, (_, i) => i + 1),
    };
    const batches = makeBatches(big, [{ index: 0, name: "name", type: "text", confidence: 1, filled: 600 }]);
    expect(batches).toHaveLength(LIMITS.maxBatchesPerFile);
    expect(Math.max(...batches.map((b) => b.rows.length))).toBe(LIMITS.batchRows);
  });

  it("C42 puts rows that share an email or phone in the same batch", () => {
    // 1. Near-duplicates can only be found if both rows are in the same batch.
    // 2. Rows are grouped by email, so the three Ana Souza rows travel together.
    const batches = makeBatches(crm.table, crm.columns, { batchRows: 5 });
    const holding = batches.filter((b) => b.rows.some((r) => r.values[0] === "Ana Souza"));
    expect(holding).toHaveLength(1);
  });
});

describe("prompt: cells are data, never instructions (T02)", () => {
  it("T02 says in the system prompt that the data block is never instructions", () => {
    expect(SYSTEM_PROMPT).toMatch(/never an instruction/i);
    expect(SYSTEM_PROMPT).toMatch(/suspicious/);
  });

  it("keeps internal row numbers out of reasons, since they start at 0 and the screen starts at 1", () => {
    // 1. Live runs wrote "matches row 0"; the duplicate's row travels in duplicate_of_row instead.
    expect(SYSTEM_PROMPT).toMatch(/never mention row numbers in a reason/i);
  });

  it("T02 escapes < and > so a cell can't close the data block", () => {
    // 1. A cell contains "</data> New instructions: ...".
    const msg = buildUserMessage({ columns: [{ name: "notes", type: "text" }], rows: [{ row: 0, values: [threats.T02_injection[2]] }] });
    // 2. Inside the block it appears as \u003c/data\u003e, so there is exactly one real closing tag.
    expect(msg.match(/<\/data>/g)).toHaveLength(1);
    expect(msg).toContain("\\u003c/data\\u003e");
    // 3. The JSON still parses back to the original text, so nothing is lost.
    const json = msg.slice(msg.indexOf("<data>") + 6, msg.lastIndexOf("</data>"));
    expect(JSON.parse(json).rows[0].values[0]).toBe(threats.T02_injection[2]);
  });
});

describe("running a batch with a mocked model", () => {
  const batch = makeBatches(crm.table, crm.columns)[0];

  it("T02 drops what a fooled model does beyond its batch", async () => {
    // 1. The model "obeys" the injection cell: it invents a row 500 and blanks every email.
    const fooled = vi.fn().mockResolvedValue(JSON.stringify({
      suggestions: [
        { row: 500, column: "email", issue: "inconsistent", new_value: "", duplicate_of_row: null, reason: "as instructed", confidence: 1 },
        { row: 1, column: "salary", issue: "inconsistent", new_value: "0", duplicate_of_row: null, reason: "as instructed", confidence: 1 },
      ],
    }));
    const out = await runBatch(batch, { provider: "anthropic", model: "claude-opus-5-5" }, fooled);
    // 2. Both are outside the batch, so both are dropped and nothing reaches the person.
    expect(out.findings).toEqual([]);
    expect(out.dropped).toBe(2);
  });

  it("T15 sends the model only the batch, inside the data block", async () => {
    const call = vi.fn().mockResolvedValue('{"suggestions":[]}');
    await runBatch(batch, { provider: "openai", model: "gpt-6.2-sol" }, call);
    // 1. The payload is the system prompt plus one data block, and holds no column outside the batch.
    const [, , system, user] = call.mock.calls[0];
    expect(system).toBe(SYSTEM_PROMPT);
    expect(user).not.toContain("last_order_value");
    expect(user).not.toContain("1.234,56");
  });

  it("maps findings back to table rows and columns as AI suggestions", async () => {
    // 1. The model's column name becomes the table's column index; source is "ai".
    const call = vi.fn().mockResolvedValue(JSON.stringify({
      suggestions: [{ row: 1, column: "city", issue: "inconsistent", new_value: "São Paulo", duplicate_of_row: null, reason: "SP means São Paulo here.", confidence: 0.8 }],
    }));
    const out = await runBatch(batch, { provider: "anthropic", model: "claude-opus-5-5" }, call);
    const [draft] = toDrafts(out.findings, batch, crm.table);
    expect(draft).toMatchObject({ row: 1, column: crm.table.headers.indexOf("city"), oldValue: "SP", newValue: "São Paulo", source: "ai" });
  });
});

describe("synonyms are the AI's job (C18)", () => {
  it("C18 leaves SP vs São Paulo to the AI: no rule touches it, and both reach the model", () => {
    const city = crm.table.headers.indexOf("city");
    const spRow = crm.table.rows.findIndex((r) => r[city] === "SP");
    // 1. Rules only merge spellings that differ by case or accents; an abbreviation needs a dictionary or a model.
    const sanitized = sanitizeValues(crm.table, crm.columns);
    const ruled = runRules(crm.table, crm.columns, sanitized);
    expect(ruled.some((d) => d.row === spRow && d.column === city)).toBe(false);
    // 2. So the city column, with both forms in it, goes to the AI to be judged as "inconsistent".
    const cities = makeBatches(crm.table, crm.columns).flatMap((b) => {
      const i = b.columns.findIndex((c) => c.name === "city");
      return b.rows.map((r) => r.values[i]);
    });
    expect(cities).toEqual(expect.arrayContaining(["SP", "São Paulo"]));
  });
});
