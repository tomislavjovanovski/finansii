# FINANSII — Database Design

PostgreSQL 16 via Prisma. `backend/prisma/schema.prisma` is the source of truth for what is implemented; this document is the design target and must stay in sync. Conventions: UUID PKs (UUIDv7 via Prisma `uuid(7)`), `createdAt/updatedAt timestamptz`, **money as `NUMERIC(19,4)` (Prisma `Decimal`) + `currency CHAR(3)`** (decision D-01, revised in Phase 1), booking/value dates as `DATE`, enums as Postgres enums, soft delete via `deletedAt` for user-deletable aggregates.

> **Naming note.** Entities below that are not yet implemented (Transaction, Budget…) still show Phase 0 field names ending in `Minor` (e.g. `amountMinor`, `plannedMinor`). When each is migrated it will use a `Decimal` column (`amount`, `planned`, …) per the convention above; domain code converts to integer minor units for calculation (ARCHITECTURE R1).

## 0. Implemented in Phase 1

| Table | Notes |
|---|---|
| `User` | email stored lowercase (CHECK `email = lower(email)`), argon2id `passwordHash`, `isActive` |
| `Session` | `tokenHash` (SHA-256 of the cookie token), `activeHouseholdId`, absolute `expiresAt`, `lastSeenAt` (idle expiry), `revokedAt` |
| `Household` | `baseCurrency`/`countryCode` CHECKs, `isDemo`, soft delete |
| `HouseholdMember` | unique `(householdId, userId)`; unique `(id, householdId)` as target for composite FKs |
| `HouseholdInvitation` *(addition)* | `tokenHash`, `role` (CHECK ≠ OWNER), 7-day expiry, partial unique index: one open invitation per `(householdId, email)`; `invitedByMemberId` is `SET NULL` when the inviter leaves |
| `Bank` | global reference data, seeded (NLB_MK, STOPANSKA, KOMERCIJALNA, CASH, OTHER); per-household custom banks deferred to Phase 2 |
| `BankAccount` | `openingBalance Decimal(19,4)`, `visibility` SHARED/PRIVATE, `ibanLast4` (CHECK), **composite FK `(ownerMemberId, householdId) → HouseholdMember(id, householdId)`** so an owner from another household is impossible at the database level; partial unique index on `(householdId, lower(name))` for live accounts |
| `AuditLog` | append-only: a trigger rejects UPDATE/DELETE (TRUNCATE is still possible for the test harness); no FKs so entries survive deletions |

Migrations: `20261229145313_init` (schema + hand-written CHECKs, partial/expression indexes, audit trigger), `20261229145618_invitation_inviter_nullable`, and `20261229170500_transactions_and_imports` (below).

### Phase 2 / Step 1 tables

| Table | Notes |
|---|---|
| `Transaction` | Signed `amount Decimal(19,4)` (+ = in, − = out) with `currency`, `direction`, `type` (INCOME/EXPENSE/TRANSFER/REFUND/REVERSAL), `status` (PENDING/COMPLETED/CANCELLED), `transactionDate`, optional `bookingDate`, `description` (editable) vs `originalDescription` (as received, never edited), `counterpartyName`, `bankReference` (stable bank id), `externalReference`, `balanceAfter`, `fingerprint` + `fingerprintSeq`, `source` (MANUAL/IMPORT), `importBatchId`, soft delete. Composite FK `(accountId, householdId)` → `BankAccount(id, householdId)`. CHECKs: `amount <> 0`; direction agrees with sign; INCOME > 0, EXPENSE < 0, REFUND > 0; currency format; fingerprint is 64 hex chars. **Partial unique indexes:** `(accountId, bankReference)` where not null, and `(accountId, fingerprint, fingerprintSeq)` for imported rows without a reference — duplicate protection that holds under concurrent imports. Soft-deleted rows keep their place in both indexes |
| `ImportBatch` | One uploaded file: account, sanitized filename, `fileHash` (SHA-256), size, format, sheet, parser key, detected `headers`, applied `mapping`, preview counts (`rowsDetected/Valid/Invalid/Duplicate/NeedsReview`) and result counts (`rowsImported/SkippedDuplicate/SkippedByUser/Updated`), period, status PREVIEW/COMMITTED/CANCELLED/FAILED, warnings. Composite FK to the account's household. The file itself is not stored |
| `ImportRow` | One source row: `raw` (original cells), `parsed`, `fingerprint`, `bankReference`, `decision` (NEW/DUPLICATE/NEEDS_REVIEW/INVALID), `reviewReason`, `matchedTransactionId`, user `resolution`, final `outcome`, `errors`, and the `transactionId` it created or updated. Cascades with its batch |
| `BankAccount` (changed) | Added `UNIQUE (id, householdId)` as target for composite FKs. "Inactive" in the UI is `isArchived` |

Supported currencies were widened from 5 to 20 ISO 4217 codes (MKD, EUR, USD, GBP, CHF, RSD, BGN, ALL, BAM, TRY, CAD, AUD, SEK, NOK, DKK, PLN, CZK, HUF, RON, JPY with exponent 0) in `shared/src/common.ts`; the database stores any `[A-Z]{3}`.

## 1. Entity-relationship overview
```mermaid
erDiagram
  User ||--o{ HouseholdMember : "joins"
  Household ||--o{ HouseholdMember : "has"
  User ||--o{ Session : "has"
  Household ||--o{ BankAccount : "owns"
  HouseholdMember ||--o{ BankAccount : "owner"
  Bank ||--o{ BankAccount : "issues"
  BankAccount ||--o{ Transaction : "holds"
  Household ||--o{ Category : "defines"
  Category ||--o{ Category : "parent"
  Household ||--o{ Merchant : "defines"
  Merchant ||--o{ MerchantAlias : "has"
  Merchant }o--o| Category : "default"
  Transaction }o--o| Category : "categorized as"
  Transaction }o--o| Merchant : "at"
  Household ||--o{ CategorizationRule : "defines"
  CategorizationRule }o--|| Category : "assigns"
  BankAccount ||--o{ ImportBatch : "imported into"
  ImportBatch ||--o{ ImportFile : "contains"
  ImportFile ||--o{ ImportRow : "has"
  ImportRow ||--o| Transaction : "produced"
  Household ||--o{ Budget : "plans"
  Budget ||--o{ BudgetAllocation : "has"
  BudgetAllocation }o--o| Category : "for"
  BudgetAllocation }o--o| SavingsGoal : "funds"
  Household ||--o{ SavingsGoal : "has"
  SavingsGoal ||--o{ GoalContribution : "receives"
  GoalContribution }o--o| Transaction : "evidenced by"
  Household ||--o{ RecurringPayment : "tracks"
  Household ||--o{ AuditLog : "records"
```

## 2. Tables

### Identity & tenancy
**User** — `id`, `email` (citext, unique), `passwordHash`, `displayName`, `locale`, `totpSecretEnc?`, `isActive`, `lastLoginAt`, timestamps. Global (not tenant-owned).
**Session** *(addition)* — `id`, `userId` FK, `tokenHash` (unique), `createdAt`, `lastSeenAt`, `expiresAt`, `revokedAt?`, `userAgentHash?`, `ipHash?`. Idx `(userId)`, `(expiresAt)`.
**Household** — `id`, `name`, `baseCurrency` (default `MKD`), `countryCode` (default `MK`), `isDemo`, timestamps, `deletedAt?`. This is the tenant.
**HouseholdMember** — `id`, `householdId` FK, `userId` FK, `role` enum(`OWNER`,`ADMIN`,`MEMBER`,`VIEWER`), `displayName?`, `joinedAt`. Unique `(householdId, userId)`. Invariant: ≥ 1 `OWNER` per household (enforced in service + test).

### Banking
**Bank** — `id`, `code` (unique, e.g. `NLB_MK`, `STOPANSKA`, `KOMERCIJALNA`, `CASH`, `OTHER`), `name`, `country`, `parserKey?`. Global reference data (seeded); households can add custom banks → nullable `householdId`.
**BankAccount** — `id`, `householdId` FK, `ownerMemberId` FK→HouseholdMember, `bankId` FK, `name`, `type` enum(`CHECKING`,`SAVINGS`,`CARD`,`CREDIT_CARD`,`CASH`,`OTHER`), `currency`, `ibanEnc?`, `ibanHash?` (HMAC blind index), `ibanLast4?`, `openingBalanceMinor`, `openingBalanceDate`, `visibility` enum(`SHARED`,`PRIVATE`), `isDemo`, `isArchived`, timestamps, `deletedAt?`. Unique `(householdId, bankId, ibanHash)` where `ibanHash` not null. Idx `(householdId, ownerMemberId)`.

### Transactions
**Transaction** — `id`, `householdId` FK, `accountId` FK (Restrict), `type` enum(`INCOME`,`EXPENSE`,`TRANSFER`,`REFUND`,`REVERSAL`), `status` enum(`PENDING`,`COMPLETED`,`CANCELLED`), `amountMinor` (signed, ≠ 0), `currency` (= account currency, CHECK), `bookingDate` DATE, `valueDate?` DATE, `description` (normalized display), `descriptionRaw`, `counterpartyName?`, `counterpartyAccountHash?`, `bankReference?`, `fingerprint` (sha256 hex), `categoryId?`, `merchantId?`, `categorySource` enum, `categorizationRuleId?`, `categoryConfidence` smallint 0–100, `needsReview` bool, `transferGroupId?` uuid, `relatedTransactionId?` self FK, `reversedAt?`, `importRowId?` unique FK, `source` enum(`MANUAL`,`IMPORT`,`OPEN_BANKING`), `isDemo`, `notes?`, timestamps, `deletedAt?`.
- Unique `(accountId, bankReference)` WHERE `bankReference IS NOT NULL AND deletedAt IS NULL`.
- Unique `(accountId, fingerprint, fingerprintSeq)` — `fingerprintSeq` is the occurrence index of identical fingerprints (see IMPORT_ENGINE).
- Idx `(householdId, bookingDate DESC)`, `(accountId, bookingDate DESC)`, `(householdId, categoryId, bookingDate)`, `(householdId, merchantId, bookingDate)`, `(householdId, transferGroupId)`, `(householdId, needsReview)` partial.
- CHECKs: `amountMinor <> 0`; `currency ~ '^[A-Z]{3}$'`; type/sign consistency for `INCOME`/`EXPENSE`/`REFUND`; `transferGroupId` required iff `type='TRANSFER'` and linked.

### Classification
**Category** — `id`, `householdId` FK, `parentId?`, `name`, `kind` enum(`INCOME`,`EXPENSE`,`TRANSFER`,`SAVINGS`), `budgetClass` enum(`FIXED`,`VARIABLE`,`DISCRETIONARY`,`SAVINGS`,`NONE`), `color?`, `icon?`, `isSystem`, `sortOrder`, `deletedAt?`. Unique `(householdId, parentId, name)`.
**Merchant** — `id`, `householdId` FK, `name`, `normalizedName`, `defaultCategoryId?`, `deletedAt?`. Unique `(householdId, normalizedName)`.
**MerchantAlias** *(addition)* — `id`, `merchantId` FK (Cascade), `householdId`, `normalizedAlias`. Unique `(householdId, normalizedAlias)`.
**CategorizationRule** — `id`, `householdId` FK, `name`, `priority` int, `conditions` jsonb (validated by Zod schema, versioned), `categoryId?`, `merchantId?`, `confidence` smallint, `isActive`, `isBuiltin`, `createdByMemberId`, timestamps.

### Import
**ImportBatch** — `id`, `householdId` FK, `accountId` FK, `source` enum(`FILE`,`OPEN_BANKING`), `status` enum(`UPLOADED`,`PREVIEWED`,`COMMITTED`,`FAILED`,`CANCELLED`), `startedByMemberId`, `committedAt?`, counts (`rowsTotal`, `rowsNew`, `rowsDuplicate`, `rowsReview`, `rowsError`), `periodFrom?`, `periodTo?`, `summary` jsonb, timestamps.
**ImportFile** — `id`, `batchId` FK, `householdId`, `originalName` (sanitized), `storedPath` (random name, not user-controlled), `sha256` (unique per `(householdId, accountId)` to flag whole-file re-upload), `sizeBytes`, `mimeDetected`, `formatKey` (e.g. `nlb-xlsx-v1`), `detectionConfidence`, `deletedAt?`.
**ImportRow** *(addition — preserves originals)* — `id`, `fileId` FK (Cascade), `householdId`, `rowIndex`, `raw` jsonb (immutable original cells), `parsed` jsonb (normalized candidate), `fingerprint`, `bankReference?`, `decision` enum(`NEW`,`DUPLICATE_EXACT`,`DUPLICATE_PROBABLE`,`NEEDS_REVIEW`,`ERROR`,`SKIPPED`), `matchedTransactionId?`, `errors` jsonb, `reviewedByMemberId?`, `reviewedAt?`. Unique `(fileId, rowIndex)`.

### Planning
**Budget** — `id`, `householdId` FK, `scope` enum(`FAMILY`,`PERSONAL`), `memberId?`, `periodMonth` DATE (first of month), `name`, `status` enum(`DRAFT`,`ACTIVE`,`ARCHIVED`), `isScenario` bool, `baseBudgetId?` self FK, `availableMinor`, `currency`, `inputsSnapshot` jsonb (income, obligations, etc. used), `engineVersion`, timestamps. Unique active budget per `(householdId, scope, memberId, periodMonth)`.
**BudgetAllocation** — `id`, `budgetId` FK (Cascade), `kind` enum(`CATEGORY`,`GOAL`,`RESERVE`,`UNALLOCATED`), `categoryId?`, `goalId?`, `plannedMinor`, `limitMinor?`, `isManual`, `rationale` jsonb. CHECK the references match `kind` (`CATEGORY`→category; `GOAL` and `RESERVE`→goal, where `RESERVE` references the system emergency-reserve goal; `UNALLOCATED`→neither). Service-level invariant: `Σ plannedMinor ≤ availableMinor` (also verified by DB constraint trigger or post-write check in the same transaction).
**SavingsGoal** — `id`, `householdId` FK, `name`, `scope`, `memberId?`, `targetMinor`, `currency`, `targetDate?`, `linkedAccountId?`, `status` enum(`ACTIVE`,`ACHIEVED`,`PAUSED`,`CANCELLED`), `deletedAt?`. Saved amount is **derived** from contributions, not stored.
**GoalContribution** *(addition)* — `id`, `goalId` FK, `householdId`, `amountMinor` (+/−), `currency`, `contributedOn` DATE, `transactionId?` FK (unique where not null — a transaction funds at most one contribution entry), `source` enum(`MANUAL`,`TRANSFER_LINK`).
**RecurringPayment** — `id`, `householdId` FK, `accountId?`, `merchantId?`, `categoryId?`, `name`, `expectedAmountMinor`, `currency`, `cadence` enum(`WEEKLY`,`MONTHLY`,`QUARTERLY`,`YEARLY`), `nextDueDate`, `source` enum(`DETECTED`,`MANUAL`), `isFixedObligation`, `isActive`.

### Reference & audit
**ExchangeRate** *(addition)* — `id`, `baseCurrency`, `quoteCurrency`, `rateNumerator` BIGINT, `rateDenominator` BIGINT, `rateDate` DATE, `source`. Unique `(baseCurrency, quoteCurrency, rateDate, source)`. Global; source for MKD/EUR = NBRNM reference rate (entered/imported; decision D-11).
**AuditLog** — `id`, `householdId?`, `actorUserId?`, `action`, `entityType`, `entityId?`, `metadata` jsonb (IDs and counts only — no amounts/descriptions), `ipHash?`, `createdAt`. Append-only (no UPDATE/DELETE grants for app role). Idx `(householdId, createdAt DESC)`, `(entityType, entityId)`.

## 3. Ownership and isolation rules
1. Every tenant table carries `householdId`; composite FKs or service checks ensure a child's `householdId` equals its parent's.
2. `PRIVATE` accounts: transactions visible only to the owner member (and counted in family aggregates **only as totals if the owner opts in** — decision D-10).
3. Users can belong to multiple households; the active household is chosen per session.
4. Defense-in-depth: optional PostgreSQL RLS with `SET LOCAL app.household_id` per transaction (D-06).

## 4. Deletion policy
| Entity | Policy |
|---|---|
| User | Deactivate; erasure = anonymize identity fields, keep household data if other members exist |
| Household | Soft delete; hard purge after retention via explicit job |
| BankAccount | `Restrict` if transactions exist → archive (`isArchived`) or soft delete |
| Transaction | Soft delete; hard delete only by household purge. Imported ones: deletion records an `ImportRow.decision=SKIPPED` tombstone so re-import doesn't resurrect it silently |
| ImportFile/Row | Row cascades from file; file deletion allowed only for uncommitted batches (committed keep originals for audit, configurable retention) |
| Category/Merchant | Soft delete; reassign or null on referencing transactions (`SetNull`) |
| Budget/Allocation | Cascade allocations with budget; budgets archived, not deleted, once ACTIVE |
| AuditLog | Never deleted by the app |

## 5. Migrations
Prisma Migrate; one migration per coherent change; raw SQL for CHECKs, partial uniques, `citext`, triggers. CI applies all migrations to an empty DB and runs `prisma migrate diff` to detect drift. Seed: reference data (banks, default categories, built-in rules) as migration-safe idempotent upserts; demo data only via explicit `npm run seed:demo` (synthetic, `isDemo=true`).

## 6. Key access patterns (drive indexes)
Transaction list by household/date/filters; monthly aggregates by category/merchant/account; transfer pair lookup; duplicate lookup by `(accountId, bankReference)` and `(accountId, fingerprint)`; review queue; budget actuals by month; audit by household/time.
