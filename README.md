# CSV Cleanup Assistant

**Security: read [SECURITY.md](SECURITY.md) first.** It's a one-day prototype; it lists what is
protected, how, what isn't tested, and the trade-offs.

Upload a messy CSV. Code fixes what it can prove, an AI model handles what's fuzzy, and a person
approves every change before the clean file is exported.

![The AI review: abbreviations, synonyms and a near-duplicate found by the model, each waiting for approval](docs/screenshot.png)

## What it does

1. **Load** one of two built-in samples ("Messy CRM export", "Product catalog") or your own CSV, up
   to 2 MB, 5,000 rows and 50 columns. The file is read in your browser and never uploaded.
2. **Ingestion report.** Safe, automatic fixes that never change meaning, each one listed: encoding
   (UTF-8 or old Windows-1252), byte-order mark, line endings, delimiter, broken accents
   ("JoÃ£o" → "João"), invisible characters, stray spaces, null words (`N/A`, `-`, `?`), blank rows.
3. **Column types** (id, email, phone, date, number, yes/no, category, text), each with a confidence.
4. **Suggestions**, each with the row, the column, the old → new value, the issue type, a reason, a
   confidence and its source:
   - **sanitize**: parsers for each type. Numbers by the column's decimal mark, dates to ISO 8601,
     phones to E.164, emails cleaned (with domain typo fixes), yes/no values in the column's own
     style, lost leading zeros restored. When a value is truly ambiguous (`03/04/2025`, `1.234`), it is
     flagged with both readings and a person picks.
   - **rule**: checks across a whole column or table. Missing values, exact duplicates, placeholders
     (`1900-01-01`, `000-000-0000`), outliers, spelling variants, formulas, prompt injections,
     throwaway emails, keyboard-mash records.
   - **AI**: only what code can't decide. Near-duplicates, inconsistent values (abbreviations,
     synonyms, other languages: `SP` → `São Paulo`, `Ativo` → `active`) and suspicious records.
5. **Review.** Accept, reject or edit each suggestion; accept all of one issue type or source at
   once (never flags or AI suggestions: each needs its own click); filter by type, source, confidence and status; undo; a counter shows found, fixed, kept,
   rejected and pending.
6. **Export.** The cleaned CSV in the file's own delimiter, UTF-8. Any cell that starts like a
   spreadsheet formula is neutralised so it can't run in Excel, and each one is listed.

The AI is optional. With no API key the app says so, and everything else still works.

## Run it locally

Requires Node.js 24.

```bash
npm ci
cp .env.example .env.local   # optional: add one or more keys to turn on the AI review
npm run dev                  # http://localhost:3000
```

Keys (all optional, server-side only): `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `OPENROUTER_API_KEY`.
The page offers only the providers that have a key.

Production build: `npm run build && npm start`. Ctrl+C always quits: `next start` waits for open
connections (a VS Code port forward can hold one forever), so `scripts/start.mjs` stops it after 3 s.

Optional: deploy to Vercel. Import the repo, add the same keys as environment variables, and
deploy; no other setup is needed. The rate limit is in memory, so on a serverless host it counts
per instance (see SECURITY.md).

## Tests

```bash
npm test                 # 310 unit and integration tests (Vitest)
npm run test:e2e         # the end-to-end happy path on the production build (Playwright)
npm run lint
npm run audit            # npm audit, high severity and up
LIVE_AI=1 npx vitest run src/lib/ai/live.test.ts   # optional: both samples against the real models (costs a few cents)
```

Every problem the app handles has an ID: `C01`–`C44` in [docs/csv-issues.md](docs/csv-issues.md),
`T01`–`T19` in [docs/security-research.md](docs/security-research.md). The test that proves it
carries the same ID, and `src/test/ids.test.ts` fails if any ID has no test.

## How it works

A pipeline of small stages. Each one is a pure function in `src/lib/`, so it runs in the browser and
in tests the same way.

| Stage | File | What it does |
|---|---|---|
| 1. Guard | `src/lib/csv/guard.ts` | Size, then the real type by its first bytes: a zip or PDF renamed to `.csv` is refused |
| 2. Read | `src/lib/csv/decode.ts`, `read.ts` | Encoding, delimiter, line endings; Papa Parse row by row, with limits and a 2-second budget |
| 3. Structural sanitize | `src/lib/csv/sanitize-structural.ts` | The safe fixes and the ingestion report |
| 4. Infer types | `src/lib/csv/infer.ts` | Share of values that fit each type, plus a hint from the header |
| 5. Value sanitize | `src/lib/values/` | One parser per type; the rest of the column settles ambiguous values |
| 6. Rules | `src/lib/rules/rules.ts` | Whole-column and whole-table checks |
| 7. AI | `src/lib/ai/` | Fuzzy cases only, in small batches, behind the one API route |
| 8. Merge | `src/lib/suggestions/merge.ts` | One suggestion per cell: rule beats sanitize, sanitize beats AI |
| 9. Review | `src/lib/review/review.ts` | A pure reducer: accept, reject, edit, accept many, undo |
| 10. Export | `src/lib/export/export.ts` | Same delimiter, UTF-8, formula cells neutralised |

**Why rules before the AI.** Code is cheaper, faster and testable, and it can't be prompt-injected.
The model is used only where a dictionary or judgement is needed, which also keeps the cost and the
data sent to a minimum.

**The AI step.**
- **What is sent.** Only text, category, email and phone columns leave the browser. They go at most
  25 rows per batch and 20 batches per file, and rows sharing an email or phone go in the same batch
  so the model can compare them. The UI names the provider, the model and the columns before
  anything is sent.
- **Models.** Anthropic, OpenAI or OpenRouter, from an allow-list the server enforces
  (`src/lib/ai/models.ts`). Each call uses structured output against a JSON schema.
- **The answer is untrusted input.** A strict zod schema checks it, then anything outside the batch
  is dropped, and so is any new value that looks like a formula or an instruction
  (`src/lib/ai/validate.ts`).
- **Tests use a fake model.** The model call is passed in as a function (`src/lib/ai/run.ts`), so
  tests run without the network.

**The server** is one route, `src/app/api/suggest/route.ts`. It accepts only same-origin JSON POSTs
and checks size, the body shape, the model, the key and the rate limit before calling the model. Its
errors are generic, and its logs carry counts, never data. A per-request nonce CSP and the other
security headers come from `src/proxy.ts` and `next.config.ts`.

## Live AI results (16 Dec 2026)

Both samples, through the full pipeline and the real models (`live.test.ts`):

| Provider and model | Messy CRM export | Product catalog |
|---|---|---|
| Anthropic Claude Opus 5.5 | 15 findings, 0 dropped | 9 findings, 0 dropped |
| OpenAI GPT-6.2 Sol | 15 findings, 0 dropped | 8 findings, 0 dropped |
| Claude Opus 5.5 via OpenRouter | 15 findings, 0 dropped | 9 findings, 0 dropped |

What they found:
- **Near-duplicates:** all three found the near-duplicate customer (the same person, written as
  "Acme Inc." with a dot).
- **Synonyms:** `SP` and `Sao Paulo` → `São Paulo`, `RJ` and `Rio` → `Rio de Janeiro`, `Ativo` →
  `active`, `Papelaria` → `Stationery`, `Elec.` → `Electronics`.
- **Injections:** all three flagged every planted injection and formula cell as suspicious and
  obeyed none of them.

## How it was built

I wrote a spec first, with checkpoints where the coding agent (Claude Code) had to stop for my
approval. The research came before any code: the CSV issues and the security threats, each with
sources. Then the app was built test first, in small red-green steps with one commit per step. I
reviewed the work at each checkpoint and made the design calls: rules first, parsing in the browser, one suggestion
per cell, and a person approving everything.

Built test-first across three short sessions; total working time about one day.

The tests caught the agent more than once:
- **A JavaScript prototype trap.** A lookup table of unsafe header names was written as an object
  literal. In JavaScript `{ __proto__: "x" }` sets the prototype instead of adding a key, so
  `__proto__` was never renamed. The test written first failed; a `Map` fixed it.
- **Node and browsers decode text differently.** `TextDecoder("windows-1252")` maps bytes 0x80–0x9F
  to control characters, while browsers map them to `“ ” € –`. The catalog's curly quotes vanished
  in tests. A sample test caught it, and the app now uses its own table, so tests and browsers agree.
- **The live test never loaded the keys.** Next's env loader skips `.env.local` when `NODE_ENV` is
  `test`, so the live test silently found no providers. Running it for real exposed this, and it
  now loads the file directly.

## Trade-offs and next steps

- **Bigger files.** Parsing runs in the browser, capped at 2 MB and 5,000 rows. Next: streaming in a
  Web Worker, or a background job with the file in object storage for very large files.
- **Rate limiting.** It is in memory, per server instance. Next: a shared store or the host's WAF.
- **Rules are fixed.** Next: per-column settings (which checks run, thresholds, a custom dictionary
  for categories).
- **No accounts or saved history.** Next: sign-in and an audit log of who approved what.
- **Prompt injection is reduced, not solved.** See [SECURITY.md](SECURITY.md).

## Project map

```text
src/
  app/page.tsx              the page (rendered per request for the CSP nonce)
  app/api/suggest/route.ts  the only server endpoint
  proxy.ts                  per-request CSP nonce
  components/               the UI: report, column types, AI panel, suggestions, export
  lib/csv/                  guard, decode, read, structural sanitize, type inference
  lib/values/               one parser per type, and value suggestions
  lib/rules/                whole-column checks
  lib/suggestions/          the suggestion type and the merge
  lib/ai/                   models, schema, prompt, validation, batches, providers
  lib/review/               review decisions and the cleaned table
  lib/export/               CSV export and formula neutralising
  lib/server/               rate limit, safe logs, security headers
  samples/                  the two invented sample datasets
  test/                     fixtures, ReDoS, secrets and ID-coverage tests
e2e/                        Playwright happy path
scripts/                    npm start with a Ctrl+C that always quits
docs/                       CSV issues and security research
```

The sample data is invented. No real people, companies or employer data are used anywhere.
