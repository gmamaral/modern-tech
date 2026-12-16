# Security

> Built with AI assistance and reviewed by a person. The measures here follow the security standards and guidance published as of December 2026 (OWASP Top 10, OWASP Top 10 for LLM Applications, and the framework docs cited in docs/security-research.md). Threats, especially against AI systems, change fast: new prompt-injection techniques appear regularly, and measures that are sound today may not be tomorrow. This is a one-day prototype. It has not had an independent security review or penetration test. Don't use it on sensitive or production data without one.

The full research, with sources and the reasoning behind each measure, is in
[docs/security-research.md](docs/security-research.md). Each threat has an ID (`T01`…), and the test
that proves its measure carries the same ID, so `grep -rn T13 src e2e` finds the proof.
`src/test/ids.test.ts` fails if any documented ID has no test.

## The design decision that removes most of the risk

The CSV is read, cleaned and checked **in the browser**. The file is never uploaded and nothing is
stored. The only server endpoint, `POST /api/suggest`, receives one JSON batch of at most 25 rows,
holding only text, category, email and phone columns. It sends the batch to the chosen model and
returns validated suggestions. A person approves every change before it reaches the export, and
each AI suggestion needs its own click: accept-all never takes one.

## Measures

| ID | Threat | Measure | Proof |
|---|---|---|---|
| T01 | Formula injection on export | Cells starting with `= + - @`, tab, CR, LF or their full-width forms get a leading `'` and are quoted; real numbers and E.164 phones stay numeric; each neutralised cell is listed | `export.test.ts`, e2e |
| T02 | Prompt injection in cells | A rule flags instruction-like cells before the AI; cells travel as escaped JSON in a `<data>` block that the system prompt says is never instructions | `rules.test.ts`, `batch.test.ts` |
| T03 | Improper output handling | Strict zod schema; only rows and columns of the batch; formula-like or instruction-like new values dropped and counted | `validate.test.ts` |
| T04 | XSS through cells, headers, file names | React text rendering only; lint bans `dangerouslySetInnerHTML`; nonce CSP as a second layer | `render-xss.test.tsx` |
| T05, T06 | Upload abuse | 2 MB, 5,000 rows, 50 columns, 2,000 characters per cell; type by magic bytes, not extension | `guard.test.ts`, `read.test.ts` |
| T07, T09 | Pathological files | 2-second parse budget; an unclosed quote is reported, not fatal | `read.test.ts` |
| T08 | ReDoS | Anchored, bounded regexes; every detector timed on 50 KB attack strings | `redos.test.ts` |
| T10 | Cost abuse | Model allow-list; 10 requests a minute and 200 a day per IP, 2,000 a day overall; 25 rows and 20 batches per file; 8,192-token reply cap; 30 s timeout | `rate-limit.test.ts`, `api-suggest.test.ts` |
| T11 | Secret exposure | Keys only in server env vars; provider SDKs only in a `server-only` module; the build output is scanned for key names and key shapes | `secrets.test.ts` |
| T12 | Prototype pollution via headers | Rows are arrays, never objects keyed by header; `__proto__`, `constructor`, `prototype` renamed | `sanitize-structural.test.ts` |
| T13 | CSRF and API abuse | Only `POST`; JSON only; `Origin` must match the host (`null` refused); `Sec-Fetch-Site` must be same-origin; strict body schema | `api-suggest.test.ts`, e2e |
| T14 | Missing security headers | Per-request nonce CSP with `strict-dynamic`; nosniff, no referrer, no framing, COOP, HSTS, Permissions-Policy; the API's CSP allows nothing | `headers.test.ts`, e2e |
| T15 | Data privacy | No database; the UI names the provider, model and columns before the first AI call; logs hold counts and codes only | `log.test.ts`, `batch.test.ts` |
| T16 | Supply chain | Committed lockfile, exact versions, few runtime dependencies; `npm audit`: **0 vulnerabilities** (16 Dec 2026) | `npm run audit` |
| T17 | Error handling | Generic messages and short codes; provider errors never echo the request or the key | `api-suggest.test.ts` |
| T18 | Hidden context exposure | The prompt holds no secrets; reasons are capped at 280 characters | `validate.test.ts` |
| T19 | Wrong AI suggestions | Every change is a suggestion with a reason and confidence; rules and parsers win over the AI on the same cell | `merge.test.ts` |

## Trade-offs, stated

- **`style-src 'unsafe-inline'`.** Component styles are inline; scripts are not. Inline styles can't run code, but they can be used to restyle the page if markup injection were ever possible.
- **The rate limit lives in memory, per server instance.** On a serverless host each instance counts on its own, and an attacker who controls `X-Forwarded-For` behind an untrusted proxy can change their apparent IP. In production, use the host's WAF rate limiting or a shared store.
- **Prompt injection is reduced, not solved.** The injection rule is pattern-based and English-first. Layers (rule, data block, strict schema, batch-bound validation, human approval) limit what a successful injection can do, not whether one succeeds.
- **The export keeps numbers numeric.** Values like `-150` or `+5511987654321` are not neutralised, because they can't run as formulas. Anything else that starts with a trigger character is.
- **The export starts with a UTF-8 BOM,** so Excel opens accents correctly. A few strict tools may show it as an extra character in the first header.
- **Anthropic's server-side refusal fallback** is on for Claude Opus 5.5 and Sonnet 5.5: if the model declines a batch for safety reasons, Anthropic retries it on another model in the same call.
- **Rows sent to the AI leave your machine.** They go to the provider you choose, under that provider's data policy. Choose no AI (leave the keys empty) for data that must not leave the browser.

## Not tested

These threats are known and not covered by an automated test here:

- Prompt injection in other languages, encodings (base64, homoglyphs, zero-width tricks) or split across cells.
- Distributed or network-level denial of service; only the per-instance limits are tested.
- A compromised dependency (beyond `npm audit` and the lockfile).
- The provider's own data retention and logging of the rows sent to it.
- Browser behaviour of the CSP against a real injected script; the e2e test only checks that the policy is sent and that the app raises no violation.
- Clickjacking in a real browser; only the headers are checked.
- Parser bugs inside Papa Parse or libphonenumber-js beyond our inputs, including ReDoS in their own code.
- Secrets leaked by provider SDK debug logging, if someone turns it on.
- Authentication and authorisation: the prototype has none, and nothing per user to protect.

## Reporting a problem

Please open a private security advisory on this repository's GitHub page rather than a public issue.
