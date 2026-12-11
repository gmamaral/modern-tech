# CSV issues: what we handle and how

Research done 11 Dec 2026, before any code. Each issue has an ID (`C01`...). The test that covers it
carries the same ID in its name, so `grep -r C07 src` finds the proof.

Pipeline stages referred to below: **guard** → **read** → **structural sanitize** (automatic, listed in
the ingestion report) → **type inference** → **value sanitize** (suggestions a person approves) →
**rules** → **AI** (fuzzy cases only).

Sources (accessed 11 Dec 2026):
- [RFC 4180](https://www.rfc-editor.org/rfc/rfc4180) (Oct 2005, Informational) and its
  [errata](https://www.rfc-editor.org/errata/eid5345); [draft-shafranovich-rfc4180-bis](https://datatracker.ietf.org/doc/html/draft-shafranovich-rfc4180-bis)
  (UTF-8, CR/LF tolerance).
- [Papa Parse docs](https://www.papaparse.com/docs) (v5.x): delimiter guessing, `errors` with
  `Quotes`/`MissingQuotes`, `FieldMismatch`/`TooFewFields`/`TooManyFields`.
- [pandas.read_csv](https://pandas.pydata.org/docs/reference/api/pandas.read_csv.html) (2.x): default
  `na_values`, `thousands`, `decimal`, `encoding_errors`.
- [ftfy docs](https://ftfy.readthedocs.io/) (6.x): mojibake is UTF-8 bytes decoded as cp1252/Latin-1.
- Microsoft: [Keeping leading zeros and large numbers](https://support.microsoft.com/en-us/excel/keeping-leading-zeros-and-large-numbers),
  [1900 leap-year bug](https://learn.microsoft.com/en-us/office/troubleshoot/excel/wrongly-assumes-1900-is-leap-year),
  [1900 vs 1904 date systems](https://learn.microsoft.com/en-US/office/troubleshoot/excel/1900-and-1904-date-system).
- [ITU-T E.164](https://www.itu.int/rec/T-REC-E.164) (11/2010): max 15 digits, `+` country code.
- [ISO 8601](https://www.iso.org/iso-8601-date-and-time-format.html) (2019 edition).
- [WHATWG Encoding Standard](https://encoding.spec.whatwg.org/) (living): `TextDecoder`, `fatal` mode, BOM sniffing.

## File and structure

- **C01 UTF-8 BOM.** Looks like: `﻿` glued to the first header (`"﻿name"` ≠ `"name"`).
  Detect: first bytes `EF BB BF`. Handle: strip in read, report "BOM removed". Source: WHATWG Encoding, RFC 4180-bis.
- **C02 Windows-1252 / Latin-1 file.** Looks like: `São` saved by old Excel as single byte `0xE3`.
  Detect: strict UTF-8 `TextDecoder({fatal:true})` throws. Handle: decode as windows-1252, report the
  encoding used. Source: WHATWG Encoding.
- **C03 Mojibake inside UTF-8.** Looks like: `SÃ£o Paulo`, `CafÃ©`, `â€™`. Detect: Ã/Â/â€ followed by
  a cp1252 continuation character, and the cp1252→UTF-8 round trip produces valid, shorter text.
  Handle: repair the cell automatically, list each repaired column in the report. Source: ftfy docs.
- **C04 Line endings.** Looks like: CRLF (Windows), LF (Unix), lone CR (old Mac), mixed. Detect: count
  each. Handle: normalise to LF before parsing; quoted newlines kept. Source: RFC 4180 §2, 4180-bis.
- **C05 Delimiter.** Looks like: `;` in pt-BR/EU exports (because `,` is the decimal mark), tab, pipe.
  Detect: Papa Parse guess over `, ; \t |`; we break ties by field-count consistency over the first
  rows. Handle: parse with the winner, report it, export with the same one. Source: Papa Parse docs.
- **C06 Quoted fields.** Looks like: `"Acme, Inc."`, `"line 1\nline 2"`, `"5"" screen"`. Detect/handle:
  RFC 4180 parser (Papa Parse), never split by hand. Source: RFC 4180 §2 rules 5–7.
- **C07 Unbalanced quotes.** Looks like: `"Acme, Inc` with no closing quote; it swallows following rows.
  Detect: Papa Parse `Quotes/MissingQuotes` error with row number. Handle: keep the data, list the row
  in the report as "unbalanced quote", never drop silently. Source: Papa Parse docs.
- **C08 Ragged rows.** Looks like: 4 fields under a 5-column header, or 6 fields. Detect: Papa Parse
  `FieldMismatch` (`TooFewFields`/`TooManyFields`). Handle: pad short rows with empty cells, keep extra
  fields in an `_extra_N` column; both listed in the report. Source: Papa Parse docs, RFC 4180-bis §2.
- **C09 Blank header.** Looks like: `name,,email`. Handle: rename to `column_2`, report it.
- **C10 Duplicate headers.** Looks like: `email,Email,email `. Detect: compare after trim + case-fold.
  Handle: suffix `_2`, `_3`, report it. Source: pandas `mangle_dupe_cols` behaviour (`.1` suffix).
- **C11 Header whitespace/case.** Looks like: `" Name "`. Handle: trim, collapse inner spaces; keep the
  original case for display. Report it.
- **C12 Blank and trailing rows.** Looks like: `,,,,` rows or empty lines at the end. Detect: every
  cell empty after trimming. Handle: drop, report how many and which line numbers. Source: Papa Parse
  `skipEmptyLines: 'greedy'`.
- **C13 Very large files.** Looks like: a 200 MB export. Detect: byte size, row and column counts in
  the guard. Handle: reject over the limits (2 MB, 5,000 rows, 50 columns) with a clear message; the
  README's second day is streaming. Source: Vercel 4.5 MB function payload limit (see security doc).

## Text and categories

- **C14 Leading/trailing spaces.** `" Acme "`. Detect: `trim() !== value`. Handle: structural (auto),
  counted in the report.
- **C15 Invisible characters.** Non-breaking space `U+00A0`, zero-width `U+200B..U+200D`, `U+FEFF`,
  soft hyphen `U+00AD`. Detect: a fixed character class (no backtracking). Handle: NBSP → space,
  zero-widths removed; structural, counted in the report. Source: WHATWG Encoding; Unicode `Cf` category.
- **C16 Smart quotes and dashes.** `“Acme”`, `O’Brien`, `–`. Handle: value suggestion to ASCII
  equivalents in text columns only (source sanitize).
- **C17 Case and accent variants in categories.** `active / Active / ACTIVE`, `Sao Paulo / São Paulo`.
  Detect: group by case-folded, accent-stripped key. Handle: suggest the most frequent spelling
  (source rule, `inconsistent`).
- **C18 Synonyms and abbreviations.** `SP / São Paulo`, `NY / New York`, `Inc / Incorporated`. Detect:
  cannot be done by rule without a dictionary: AI batch, `inconsistent`, with reason and confidence.

## Nulls and sentinels

- **C19 Null tokens.** `""`, `N/A`, `NA`, `n/a`, `null`, `NULL`, `None`, `none`, `-`, `--`, `?`,
  `#N/A`, `NaN`. Detect: case-insensitive exact match on the trimmed cell. Handle: map to empty
  (structural, counted per column). Source: pandas default `na_values`.
- **C20 Sentinel values.** `0` in a price/age column, `1900-01-01` or `1/1/1900` in a date column,
  `999-999-9999`, `test@test.com`, `99999`. Detect: rule per inferred type. Handle: flag as
  `sentinel`, suggest empty, never auto-apply. Source: pandas `na_values` docs (custom sentinels),
  Microsoft 1900 date system.

## Numbers

- **C21 Thousand/decimal separators.** `1.234,56` (pt-BR/EU) vs `1,234.56` (US). Detect: per column,
  which of `.`/`,` appears last and with 3-digit groups before it; the column's majority decides.
  Handle: suggestion to a plain number `1234.56`. If a value fits both readings (`1,234` or `1.234`)
  and the column gives no evidence, flag `ambiguous` with both readings. Source: pandas `thousands`/`decimal`.
- **C22 Currency symbols and codes.** `R$ 1.234,56`, `$1,234.56`, `USD 12`, `12 €`. Handle: strip to
  number, keep the currency in the reason; mixed currencies in one column are flagged, not converted.
- **C23 Percent.** `12%`, `12,5 %`. Handle: keep the column's unit (no silent ÷100). Suggest the number
  without `%` (`12.5`) and name the unit in the reason; a column mixing `12%` and `0.12` is flagged.
- **C24 Negatives in parentheses.** `(1,234.00)` accounting style. Handle: suggest `-1234`.
- **C25 Excel scientific notation.** `1.23457E+11` in an ID or phone column. Detect: matches
  `^\d(\.\d+)?E\+\d+$` in a column inferred as ID/phone. Handle: flag `format`, digits after the 15th
  are lost and cannot be recovered: no auto-fix, suggest the person re-export. Source: Microsoft
  "Keeping leading zeros and large numbers".
- **C26 Numbers stored as text.** `'123`, `="123"`. Handle: strip the Excel text guards; suggestion.
- **C27 Leading zeros lost.** ZIP `1234` next to `01234`; ID `42` next to `00042`. Detect: in ID/ZIP
  columns, most values share a fixed width and some are shorter. Handle: suggest the zero-padded value,
  confidence medium. Source: Microsoft "Keeping leading zeros".

## Dates

- **C28 Ambiguous DD/MM vs MM/DD.** `03/04/2025`. Detect: if any value in the column has a first part
  > 12 the column is DD/MM (or second part > 12: MM/DD). If the column gives no evidence, every
  ambiguous value is flagged `ambiguous` with both ISO readings; never guessed.
- **C29 Mixed formats in one column.** `2025-03-04`, `04/03/2025`, `Mar 4, 2025`, `4-Mar-25`. Handle:
  parse each with a fixed list of formats; suggest ISO `YYYY-MM-DD`. Source: ISO 8601.
- **C30 Excel serial numbers.** `45720` in a date column. Detect: integer 1–60000 in a column inferred
  as date. Handle: convert with epoch 1899-12-30 (corrects the 1900 leap-year bug for serials > 60),
  confidence medium. Source: Microsoft 1900 leap-year bug, 1900 vs 1904 systems.
- **C31 Two-digit years.** `04/03/25`. Handle: pivot at 50 (`25` → 2025, `75` → 1975), say so in the
  reason, confidence medium.
- **C32 Time zones and ISO 8601.** `2025-03-04T10:00:00Z`, `+03:00` offsets, missing zone. Handle:
  keep the offset as given; date-only columns stay date-only; never shift to the browser's zone.
  Source: ISO 8601.
- **C33 Impossible dates.** `2025-02-30`, `31/04/2025`, `1900-02-29`. Detect: round-trip check of the
  parsed parts. Handle: flag `format`, no suggestion.

## Phones

- **C34 Formats and E.164.** `(11) 98765-4321`, `+55 11 98765 4321`, `555.123.4567`, `+1-555-123-4567
  ext. 89`. Handle: parse with libphonenumber-js, suggest E.164 (`+5511987654321`), extension kept as
  `;ext=89`. Default country inferred from the column's majority of `+CC` values; with no evidence, a
  number without a country code is flagged, not guessed. Source: ITU-T E.164.
- **C35 Phones damaged by Excel.** `5.51199E+12`. Same as C25: flagged, unrecoverable.

## Emails

- **C36 Case and whitespace.** `  John.Doe@Example.COM `. Handle: suggest trimmed, lower-case domain
  (the local part is kept: it is case-sensitive per RFC 5321, though rarely in practice).
- **C37 `mailto:` prefix.** Handle: strip it (suggestion).
- **C38 Typos in common domains.** `gmial.com`, `hotmial.com`, `yaho.com`, `gmail.con`. Detect: edit
  distance ≤ 2 to a short list of common domains. Handle: suggestion, confidence medium.
- **C39 Invalid syntax.** `john@`, `john.doe.example.com`, `a@@b.com`. Detect: a simple linear-time
  check (one `@`, non-empty local, dotted domain, no spaces), length ≤ 254. Handle: flag `format`.
  Source: RFC 5321 §4.5.3.1 (length limits).

## Booleans

- **C40 Boolean variants.** `yes/no`, `Y/N`, `1/0`, `true/false`, `T/F`, `sim/não`, `x`/empty.
  Detect: column where ≥ 90% of non-empty values map to a boolean. Handle: suggest the column's most
  common style (or `true`/`false`), not a forced format.

## Records

- **C41 Exact duplicates.** Same row after structural and value sanitizing. Handle: rule, suggest
  removing the later copy.
- **C42 Near-duplicates.** `Acme Inc` / `ACME, Inc.` with the same email. Handle: AI batch, plus a
  rule pass that groups rows by normalised email/phone to hand the AI likely candidates.
- **C43 Out-of-range numbers.** Negative quantity, age 212, price 10× the column's IQR fence. Handle:
  rule, `out_of_range`, no auto value.
- **C44 Suspicious records.** Throwaway emails, `asdf` names, a cell that reads like instructions.
  Handle: AI batch for judgement; the prompt-injection pattern rule (see security T02) always flags,
  independent of the model.
