# FINANSII — Bank Import Engine

Imports XLSX and CSV (PDF later) from North Macedonian banks into one unified, deduplicated, auditable transaction model. Manual import is independent of any Open Banking work.

> **Caveat:** exact column layouts of NLB, Stopanska Banka and Komercijalna Banka exports are **not yet known** (no samples available in Phase 0). Parser specs below define the *architecture and contract*; each bank parser is finalized against owner-provided, scrubbed sample headers (no real data committed) and synthetic fixtures. See risk R-01.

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
