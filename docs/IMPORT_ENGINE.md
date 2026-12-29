# FINANSII — Bank Import Engine

Imports XLSX and CSV (PDF later) from North Macedonian banks into one unified, deduplicated, auditable transaction model. Manual import is independent of any Open Banking work.

> **Caveat:** exact column layouts of NLB, Stopanska Banka and Komercijalna Banka exports are **not yet known** (no samples available in Phase 0). Parser specs below define the *architecture and contract*; each bank parser is finalized against owner-provided, scrubbed sample headers (no real data committed) and synthetic fixtures. See risk R-01.

## 0. What is implemented (Phase 2, Step 1) — read this first

The sections after this one are the original design; this section states what the code actually does today and where it deliberately differs. Source: `backend/src/modules/imports/`.

### Workflow (API and UI)
1. **Choose account + file.** `POST /imports?accountId=…&filename=…` with the file as the raw request body (`Content-Type: application/octet-stream`; not multipart — no extra parser dependency, size limit enforced while streaming). Importing needs permission to modify the account; the account must be active.
2. **Validate and read** (`readers/`): extension allow-list (`.csv`, `.xlsx`), size (default 10 MB, `IMPORT_MAX_BYTES`), row limit (5,000, `IMPORT_MAX_ROWS`), real content check (binary data in a `.csv`, non-ZIP in a `.xlsx` are rejected), encoding detection (UTF-8/UTF-16 BOM, else Windows-1251 with a visible warning), delimiter detection (`, ; tab |`), header-row detection with an optional override, XLSX archive guards (central directory is inspected *without decompressing*: ≤ 500 entries, ≤ 100 MB expanded, compression ratio ≤ 150, no macros / external links / embedded objects / path traversal, ZIP64 refused). Formulas are never evaluated; numbers are read as exact text, Excel dates as calendar days.
3. **Detect columns.** The generic parser suggests a mapping from header names (English, Latin and Cyrillic Macedonian synonyms — suggestions only). If date, description and amount (or debit+credit) are not all recognised, the batch is stored with `mapping = null` and the UI asks the user to map columns; nothing is guessed.
4. **Parse and normalize** (`parsers/generic.ts`, `domain/amount.ts`, `domain/date.ts`): amounts become canonical decimal strings without ever using a float (`1.234,56`, `1,234.56`, `(250,00)`, `250,00-`, currency prefixes, thousands separators). Ambiguous values such as `1,234` are **rejected** unless the file's decimal separator is known (inferred file-wide from unambiguous values, or chosen by the user). Dates: ISO, `dd.MM.yyyy`, `dd/MM/yyyy`, `dd-MM-yyyy` (slashes are day/month unless `MM/dd/yyyy` is chosen). Currency comes from the file or the account and is **never converted**: a differing currency invalidates the row (`CURRENCY_MISMATCH`). Zero amounts and amounts with more decimals than the currency allows are invalid rows, not rounded.
5. **Detect duplicates** (see §0.2) and store every row (`ImportRow`): original cells (`raw`), normalized values (`parsed`), `decision`, error codes/messages.
6. **Preview** — totals detected / valid / invalid / potential duplicates, period, per-row table; users can change the mapping (re-parses from the stored cells), resolve review rows, or **cancel**. Nothing exists in `Transaction` yet.
7. **Commit** (`POST /imports/:id/commit`): blocked while review rows are unresolved (`REVIEW_REQUIRED`) or the file hash was already committed into the account without `confirmReimport: true` (`FILE_ALREADY_IMPORTED`). Runs in one database transaction under a per-account advisory lock; idempotent (a repeated or concurrent commit of the same batch returns the committed result).
8. **Summary and history** — `GET /imports` lists every batch (also cancelled and never-confirmed ones) with counts and status; `GET /imports/:id/rows` shows each row's outcome (`IMPORTED`, `SKIPPED_DUPLICATE`, `SKIPPED_BY_USER`, `UPDATED_EXISTING`, `INVALID`).

The uploaded file itself is **not stored**; only its SHA-256, sanitized name, size and the extracted rows (`ImportRow.raw` keeps the source cells exactly, `Transaction.originalDescription` keeps the bank's text).

### 0.2 Duplicate detection as implemented (`domain/dedupe.ts`, pure and unit-tested)
Priority order from the brief: (1) bank reference, (2) file hash, (3) conservative fingerprint.

| # | Situation | Decision |
|---|---|---|
| 1 | Reference seen earlier in the same file | `DUPLICATE` (repeated in file) |
| 2 | Reference exists on the account, same amount, currency and date | `DUPLICATE` (certain) — even if the description text changed |
| 3 | Reference exists but amount or date differs | `NEEDS_REVIEW` — *reference conflict*; user may import as a new transaction (its reference is kept as a plain external reference, because references are unique) or skip |
| 4 | New reference, but an earlier export without references already holds the same fingerprint | `NEEDS_REVIEW` — *possible duplicate* |
| 5 | No reference; `(fingerprint, occurrence)` exists | `DUPLICATE` (certain). Soft-deleted transactions count: a re-imported transaction the user deleted is reported, not resurrected |
| 6 | Pending transaction on the account, same amount/currency, ±5 days, description similarity ≥ 0.5, and the incoming row is completed | `NEEDS_REVIEW` — *pending completion*: update the pending one (status → completed, booking date), import as new, or skip |
| 7 | Same day, amount and currency, similar description (≥ 0.6), different fingerprint | `NEEDS_REVIEW` — *possible duplicate* |
| 8 | Otherwise | `NEW` |

* **File hash** is used at the batch level: a file whose SHA-256 was already committed into the account is flagged in the preview and cannot be committed without explicit confirmation; row-level rules still apply, so re-importing can never create copies.
* **Fingerprint** = SHA-256 over account, transaction date, **signed** amount, currency, normalized description (case, diacritics and Cyrillic folded), normalized counterparty and running balance when present. The booking date is deliberately excluded (it may be absent in one export and present in another). Because the sign is included, **refunds and reversals never match the original**.
* **Identical rows** within a file (two coffees on one day) get increasing occurrence numbers (`fingerprintSeq`) and are both kept; a later export that shows one more identical purchase adds exactly one.
* **Concurrency:** every commit takes `pg_advisory_xact_lock` for the account, re-evaluates duplicates against what earlier commits wrote, and inserts with `ON CONFLICT DO NOTHING` against two partial unique indexes — `(accountId, bankReference)` and `(accountId, fingerprint, fingerprintSeq)` for imported rows without a reference. The database therefore refuses duplicates even if application logic is bypassed. Two batches with the same rows committed at the same time produce each transaction exactly once (tested).
* Uncertain matches are **never discarded automatically**; they block confirmation until the user decides.

### 0.3 Parsers and the NLB adapter
`StatementParser` (`parsers/types.ts`) is the extension point; the registry (`parsers/registry.ts`) lists `generic` (validated) and `nlb-mk`. **The NLB parser is NOT implemented and NOT validated.** No NLB sample export existed in the project, and column names, layout, date/number formats and reference fields must not be invented. The adapter exists so the architecture is ready: it never auto-detects, is marked "Not available yet" in the API and UI, and throws `ParserNotValidatedError` if invoked. Users import NLB files with the generic parser and a mapping they confirm themselves.

**Required to finish the NLB parser** (and likewise Stopanska / Komercijalna): one or more real export files per format the bank offers (CSV and/or XLSX), **scrubbed** of personal data but with the exact header row(s), column order, sheet name, any preamble/footer lines, date and number formats, the debit/credit convention, currency handling, and — most importantly — which column (if any) holds a unique bank transaction reference. At least one example each of: a card purchase, an incoming transfer, a fee, a refund/reversal, a pending/reserved item (if exported), and a multi-currency account. With those we add `detect()`, `suggestMapping()` or a bespoke `parseRows()`, synthetic fixtures modelled on them (never the real file), and tests; nothing else in the pipeline changes.

### 0.4 Known limitations (Step 1)
* PDF statements are not supported. Legacy `.xls` and macro workbooks are refused by design.
* Excel numbers are read as the text stored in the file; a cell formatted to *display* fewer decimals than it stores is read at full stored precision.
* Date cells stored as plain numbers (not formatted as dates) are not interpreted; the row is reported as an invalid date.
* Windows-1250/1252 files are decoded as Windows-1251 (with a warning); re-export as UTF-8 if letters look wrong.
* Re-mapping columns resets review decisions. A committed import cannot yet be rolled back (backlog X-6).
* Balance reconciliation (§6) is not implemented; the running balance is only used in fingerprints.
* The first commit in a new import blocks other imports into the *same account* until it finishes (by design, via the advisory lock).

## 1. Pipeline
```
upload → validate file → detect format → parse to RawRows → normalize → dedupe/match → categorize
      → transfer candidates → PREVIEW (nothing persisted as transactions) → user review → COMMIT (transactional, idempotent) → history
```
1. **Upload & validate** — size, extension, magic bytes, XLSX zip guards, encoding sniff (UTF-8, UTF-8 BOM, Windows-1251/1250 for Cyrillic/Latin), SHA-256 file hash; warn if the same file hash was already committed for the account.
2. **Detect format** — each parser exposes `detect(sheet|csv header sample) → { score 0–1, evidence }`. Highest score ≥ 0.8 and clear margin over runner-up auto-selects; otherwise the user picks (or maps columns for generic CSV). Detection is deterministic and returns its evidence (matched headers) for display.
3. **Parse** — parser yields `RawRow[]` (original cells + row index), plus statement metadata when present (account number/IBAN, currency, period, opening/closing balance). Original rows are stored immutably in `ImportRow.raw`.
4. **Normalize** — to `NormalizedTransaction` (below). Parsing of numbers/dates is locale-aware and explicit per parser (decimal comma vs point, `dd.MM.yyyy`, Excel serial dates). Amounts parsed from strings into minor units by string manipulation — never `parseFloat`.
5. **Dedupe** — see §4.
6. **Categorize** — same engine as manual entry (ARCHITECTURE §6); results are preview-only until commit.
7. **Transfer detection** — see §5.
8. **Preview** — counts (new / duplicates / needs review / errors), date range, totals by currency, balance reconciliation result, sample rows, row-level errors. User can adjust account, resolve review items, exclude rows.
9. **Commit** — single DB transaction per batch (chunked inserts); idempotent by batch id; writes `Transaction` + links `ImportRow.matchedTransactionId`; audit log; batch → `COMMITTED`. A crashed commit leaves no partial data.

## 2. Parser module contract
```ts
interface StatementParser {
  key: string;                    // 'nlb-xlsx-v1'
  bank: BankCode;
  formats: ('xlsx' | 'csv')[];
  detect(sample: SheetSample): DetectionResult;
  parse(input: ParserInput): ParsedStatement;   // pure: no DB, no clock
}
type ParsedStatement = {
  meta: { accountIdentifier?: string; currency?: string; periodFrom?: string; periodTo?: string;
          openingBalanceMinor?: bigint; closingBalanceMinor?: bigint };
  rows: { rowIndex: number; raw: Record<string, unknown>; tx?: NormalizedTransaction; errors: RowError[] }[];
};
```
Parsers: `nlb`, `stopanska`, `komercijalna`, `generic-csv` (column mapping saved per account as a reusable profile). A parser version is stored with each file (`formatKey`) so behavior is reproducible; changing a parser means a new key, not an in-place change.
Registry is explicit (no dynamic discovery); adding a bank = new folder + fixtures + registry line.

## 3. Unified model (`NormalizedTransaction`)
`bookingDate`, `valueDate?`, `amountMinor` (signed), `currency`, `status` (PENDING/COMPLETED), `descriptionRaw`, `counterpartyName?`, `counterpartyAccount?`, `bankReference?`, `runningBalanceMinor?`, `typeHint?` (fee, card purchase, ATM, transfer…), `rowIndex`. Type (`INCOME`/`EXPENSE`/`TRANSFER`/…) is derived by domain logic, not by the parser alone.
Many MK bank exports use separate debit/credit columns → parser converts to a single signed amount (exactly one side non-zero, else row error).

## 4. Duplicate detection
Goal: never create a second copy of a real transaction; never silently merge two *distinct* transactions; never merge uncertain matches automatically.

**Normalization for matching:** description lowercased, diacritics/transliteration folded, whitespace collapsed, volatile tokens (time stamps, terminal ids) stripped per-parser.

**Keys**
- `bankReference` — bank-provided unique id (if the parser can extract one). Scope: `(accountId, bankReference)`.
- `fingerprint = sha256(accountId | bookingDate | valueDate? | amountMinor | currency | normalizedDescription | counterpartyAccount? | runningBalanceMinor?)`. Including running balance (when present) makes identical-looking repeat purchases distinguishable.
- `fingerprintSeq` — occurrence index (1,2,…) of identical fingerprints **within the same statement row order**, so two genuine same-day identical coffees are two transactions, and re-importing the file reproduces the same `(fingerprint, seq)` pairs.

**Decision table (per row, evaluated in order)**
| # | Condition | Decision | Automatic? |
|---|---|---|---|
| 1 | `bankReference` equal to existing tx on the account, same amount/currency | `DUPLICATE_EXACT` (skip) | yes |
| 2 | `bankReference` equal but amount/date differ | `NEEDS_REVIEW` (possible correction/reversal) | no |
| 3 | No reference; `(fingerprint, seq)` exists | `DUPLICATE_EXACT` (skip) | yes |
| 4 | Existing `PENDING` tx on account with same amount, currency, and booking date within ±N days (default 5) and similar description (token Jaccard ≥ 0.6) | `NEEDS_REVIEW` as *pending→completed* candidate; proposed action "update existing" | no (one-click confirm) |
| 5 | Same account, same amount, date within ±1 day, similar description but fingerprint differs (e.g. bank reformatted text) | `DUPLICATE_PROBABLE` → `NEEDS_REVIEW` | no |
| 6 | Otherwise | `NEW` | yes |

Rule 3 is treated as certain only because the fingerprint includes every identifying field; if a parser can't supply running balance/reference, the preview flags "weak identifiers" and the sequence mechanism is used. Rows deleted by the user leave a tombstone (`SKIPPED`) so re-importing doesn't resurrect them without a prompt.
**Incremental imports:** overlapping periods are normal; the same pipeline classifies overlap as duplicates. Preview shows overlap range and counts. Statement boundary rows (same date on both sides of the cut) are covered by `(fingerprint, seq)`.
**Review UI contract:** each review row shows the candidate side-by-side with the matched existing transaction and offers: *Import as new*, *Mark duplicate (skip)*, *Update existing (pending→completed)*. The choice is stored on `ImportRow` (`reviewedBy/At`).

## 5. Transfer detection
Runs on preview and after commit (for later-imported counterparts).
- Candidate pair: opposite signs, different accounts in the same household, same currency (cross-currency pairs allowed only with an exchange-rate tolerance and flagged as needing review), booking dates within ±3 days, not already linked.
- Strong signals: counterparty IBAN equals an own account IBAN (via blind index), description keywords (own-transfer markers, per-bank), exact amount equality.
- **Auto-link only when** exactly one candidate satisfies strong signals both ways. Multiple or weak candidates → review. Never auto-link across households.
- Transfer fee lines stay as expenses. Unmatched transfer to own account (counterpart not yet imported) is marked `TRANSFER` with `transferGroupId` pending and shown as "awaiting counterpart".

## 6. Balance reconciliation
If statement provides opening/closing balances or running balances: `opening + Σ(amounts) == closing` per currency; mismatch is a preview warning (not a blocker) listing the gap — surfaces missing or double-counted rows.

## 7. Errors & manual review
Row errors are typed (`INVALID_DATE`, `INVALID_AMOUNT`, `MISSING_COLUMN`, `AMBIGUOUS_SIGN`, `CURRENCY_MISMATCH`, `UNKNOWN_FORMAT`…) with row index and safe message (no cell content in server logs). Commit proceeds without error rows only after explicit user confirmation; downloadable error report CSV (formula-injection-safe). Currency in file ≠ account currency blocks commit unless the user changes the account.

## 8. Import history
`ImportBatch` + `ImportFile` listing: who, when, file name, format key, period, counts, status; drill-down to rows and decisions; ability to cancel uncommitted batches; **rollback of a committed batch** (soft-deletes transactions created by it, with audit entry) — P1.

## 9. Testing
- Synthetic fixtures per bank (CSV & XLSX) under `tests/fixtures/synthetic/`, generated by a script so they are reproducible.
- Unit: each parser (detect + parse, edge cases: debit/credit split, decimal comma, Cyrillic text, empty rows, totals row, merged cells, Excel serial dates); amount string → minor units table tests; fingerprint stability; dedupe decision table; transfer pairing; reconciliation.
- Property: re-importing any generated statement yields zero new rows; permuting overlap windows yields the same final set.
- Integration: upload validation (bad magic bytes, oversize, zip bomb), preview persistence, commit idempotency, household isolation, concurrent commit.
- E2E: import preview and duplicate prevention.

## 10. Future
PDF statements (text-based first; OCR out of scope), Open Banking provider feeding the same pipeline (`source=OPEN_BANKING`), saved column-mapping profiles, import rules (e.g. auto-skip card holds).
