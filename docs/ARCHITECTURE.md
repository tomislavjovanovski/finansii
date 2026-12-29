# FINANSII — Architecture

## 1. Overview
Modular monolith, three deployable units: **frontend** (static SPA), **backend** (one Node/Express process), **PostgreSQL**. No microservices, no message broker, no cache in v1. Background work (imports, recurring detection) runs in-process via a simple DB-backed job table if needed, otherwise synchronously within request limits.

```
Browser (React SPA)
   │  HTTPS, cookie session + CSRF header
   ▼
Reverse proxy (Caddy, TLS)  ── serves SPA static files, proxies /api → backend
   ▼
Backend (Express, TS)
 ├─ HTTP layer: routes → Zod validation → auth/authz middleware
 ├─ Application layer: services (use-cases, transactions)
 ├─ Domain layer (pure TS): money, categorization, dedupe, transfers, budget, analytics
 ├─ Infrastructure: Prisma repositories, file storage, parsers, BankDataProvider adapters
 ▼
PostgreSQL 16
```

## 2. Technology (confirmed by brief)
| Layer | Choice |
|---|---|
| Frontend | React, TypeScript (strict), Vite, Tailwind CSS, shadcn/ui, Recharts, React Router, TanStack Query, React Hook Form, Zod |
| Backend | Node.js 22 LTS, Express, TypeScript (strict), REST, Prisma |
| DB | PostgreSQL 16 |
| Infra | Docker, Docker Compose, Prisma migrations, `.env` config validated by Zod |
| Test | Vitest, React Testing Library, Playwright, Supertest (API integration), fast-check (property tests) |

Pinned in Phase 1 (current stable at the time, 2026-12-29): Node 22, **TypeScript 6.0** (typescript-eslint supports `<6.1`; TypeScript 7 is not yet supported by the lint toolchain), Express 5, **Prisma 7** with the `@prisma/adapter-pg` driver adapter (CLI/client both 7.10; the 8.x CLI does not yet match the 7.x client), Zod 4, Vite 8, Vitest 5, React 19, Tailwind 4, ESLint 10, Playwright 1.66. Libraries added in Phase 1 and why: `argon2` (argon2id hashing), `pino`/`pino-http` (structured, redactable logs), `helmet` (security headers), `express-rate-limit`, `cookie-parser`, `supertest` (API integration tests), `tsup` (bundle the backend together with the TypeScript-source `shared` package for production), `radix-ui` + `class-variance-authority` + `tailwind-merge` + `lucide-react` (shadcn/ui primitives, written in-repo because the shadcn CLI needs interactive network setup), `concurrently` (one-command dev). Still planned for later phases: `csv-parse`, `exceljs` (or `read-excel-file`), `fast-check`. **Do not use the npm-registry `xlsx` (SheetJS) package** — its npm releases are stale and have known vulnerabilities.

## 3. Repository layout
As implemented in Phase 1 (empty modules are not created up front).
```
finansii/
  .github/ copilot-instructions.md, instructions/, prompts/
  docs/                       design docs (this folder)
  shared/                     Zod API contracts + DTO types used by both sides (TypeScript source, no build step)
  backend/
    prisma/ schema.prisma, migrations/, seed.ts, seed-demo.ts, e2e-reset.ts
    src/
      config.ts, app.ts, server.ts, db.ts, types.ts, seed.ts
      middleware/             session, csrf, rate limiting
      shared/                 errors, error handler, logger, crypto, validation
      modules/<module>/       routes, service, repository (tenant data), policy/domain (pure)
    tests/                    API integration tests + helpers (real PostgreSQL)
  frontend/
    src/ components/{ui,layout}, features/<module>, pages, lib, test
  docker/                     backend & web Dockerfiles, Caddyfile, postgres init
  tests/e2e/                  Playwright specs
  docker-compose.yml, .env.example, playwright.config.ts, eslint.config.js, package.json (npm workspaces)
```

## 4. Backend module map
`auth`, `users`, `households` (incl. members), `banks`, `accounts`, `transactions`, `imports` (parsers/, detection, dedupe, review), `categories` (categories, merchants, rules), `analytics`, `budgets`, `goals`, `insights`, `recurring`, `audit`, `settings`, `openbanking` (Phase 6, provider abstraction).

**Dependency rules**
- `domain/` → depends on nothing except other domain code and `shared/money`.
- `service` → may call own repository, own domain, and other modules' *services* (never their repositories).
- `routes/controller` → only services.
- Modules never reach into another module's Prisma models directly; cross-module reads go through exported service functions.
- Enforce with an import-boundary lint rule (e.g. `eslint-plugin-boundaries` or `dependency-cruiser`) from Phase 1.

## 5. Financial domain rules
These are the authoritative rules; code and tests must match.

**R1 Money.** *Storage and transport:* `NUMERIC(19,4)` in PostgreSQL (Prisma `Decimal`) and decimal strings over the API, always paired with an ISO 4217 currency (decision D-01, revised in Phase 1 at the owner's direction). *Calculation:* domain code converts to `Money = { amountMinor: bigint, currency }` at the boundary (scaled by the currency exponent; amounts with more fraction digits than the currency allows are rejected, not rounded) and never uses JS `number` for money. Arithmetic only between equal currencies; cross-currency requires an explicit `convert(money, rate)` with rate as an integer-scaled rational (numerator/denominator `bigint`) and a documented rounding mode (half-even, banker's) applied once per converted line. Currency exponents come from an ISO 4217 table (MKD and EUR = 2). Anywhere later docs say `amountMinor`, they refer to this domain representation; the database column holds the equivalent decimal.

**R2 Sign.** `amountMinor` is signed: inflow > 0, outflow < 0. `type` is stored explicitly and validated against sign (`INCOME` > 0, `EXPENSE` < 0, `REFUND` > 0, `REVERSAL` opposite of the reversed transaction, `TRANSFER` either).

**R3 Types and status.**
- `INCOME`, `EXPENSE`: count in income/expense reports when status = `COMPLETED`.
- `TRANSFER`: movement between two accounts. Linked in pairs via `transferGroupId` (out-leg and in-leg). **Excluded from income/expense in consolidated (family) reporting.** Fees charged on a transfer are separate `EXPENSE` transactions.
- `REFUND`: positive amount linked to the original expense (`relatedTransactionId`); reduces that category/merchant's net spending in the refund's period (net-expense reporting) and is *not* income. Unlinked refunds are flagged for review.
- `REVERSAL`: cancels a prior transaction (`relatedTransactionId`); the pair nets to zero and both are excluded from reports (original is marked `reversed`).
- `PENDING`: shown in lists and "upcoming/available" calculations but excluded from realized totals; a pending item replaced by its completed version is matched (see IMPORT_ENGINE) rather than duplicated.
- `CANCELLED`: kept for audit, excluded everywhere.

**R4 Transfer scopes.**
- Both legs within accounts visible to the viewed scope → excluded from income/expense.
- Personal view of member A, transfer from A's account to **another member's** account → shown as *intra-household transfer* (not expense). In the family view it is internal and excluded. *(Decision D-07 to confirm.)*
- Transfer to an account outside the household (e.g. paying a person) → an `EXPENSE`, not a transfer.
- Transfer to a savings-goal account → a transfer; contribution to the goal is recorded once on the goal (see BUDGET_ENGINE).

**R5 Dates.** Bank booking and value dates are calendar dates (`DATE`) in the bank's local zone (Europe/Skopje); do not convert them through UTC. Reports bucket by booking date. `createdAt/updatedAt` are `timestamptz`.

**R6 Currency reporting.** Each account has its own currency. Family totals convert to the household base currency (default MKD) using the `ExchangeRate` effective on the transaction booking date (fallback: nearest prior). Totals show the conversion basis. Unconverted native amounts are always retrievable.

**R7 Traceability.** Every aggregate returned by analytics/budget services can return the set of transaction IDs (or a query that reproduces them) and the rule/version used.

**R8 Determinism.** Same inputs → same outputs. Domain functions take `clock`/`idGenerator` as parameters, sort with total orderings (tie-break by id), and use banker's rounding with largest-remainder distribution for splits.

## 6. Categorization
Pipeline per transaction (first decisive match wins; all evaluated for explainability):
1. **Manual** category set by user (locked, confidence 1.0, never overwritten by rules).
2. **Merchant match**: normalized counterparty/description matched to `Merchant` (exact alias, then normalized token match). Merchant has `defaultCategoryId`.
3. **User rules** ordered by `priority` (lower = earlier), then specificity, then id. Conditions: description contains/regex (safe, length-limited regex), counterparty, amount range, account, bank, direction. Action: set category and/or merchant.
4. **Built-in rules** (seeded, editable copies) for common MK merchants/keywords.
5. **Uncategorized**.

Each result stores `categoryId`, `categorySource` (`MANUAL|MERCHANT|RULE|BUILTIN|NONE`), `categorizationRuleId`, `confidence` (0–1: manual 1.0, exact merchant 0.95, rule = rule.confidence, keyword builtin ≤ 0.7). Transactions below a configurable threshold (default 0.6) go to a review queue. A manual correction offers "create rule from this correction". Re-running rules never touches `MANUAL`. Normalization (lowercase, strip diacritics/transliterate Cyrillic↔Latin, collapse whitespace, strip card/terminal noise) is shared with import fingerprinting — Cyrillic and Latin spellings of Macedonian merchants must match.

## 7. Authentication & authorization (summary; full detail in SECURITY.md)
- Email + password (argon2id, 19 MiB / 2 iterations / 1 lane). Opaque server-side sessions in PostgreSQL, token hashed (SHA-256); `HttpOnly`, `SameSite=Lax` cookie (`Secure` + `__Host-` prefix over HTTPS); CSRF via a per-session HMAC token sent in `X-CSRF-Token` plus an `Origin` allow-list. Absolute (90 d) and idle (30 d) timeouts; session list/revoke in Settings. *(Decision D-02: sessions chosen over JWT for a same-origin SPA — revocable, simpler, no token in JS.)*
- TOTP 2FA planned (P1, before any external exposure).
- Authorization: `HouseholdMember.role` ∈ `OWNER | ADMIN | MEMBER | VIEWER` plus per-account `visibility` (`SHARED | PRIVATE`). Central pure policy module (`modules/households/policy.ts`: `can`, `canManageRole`, `canViewAccount`, …) — no scattered role checks.
- Tenant isolation: `householdId` comes from the session's active membership (re-validated per request); repositories require it; composite foreign keys make cross-household ownership impossible in the database; PostgreSQL Row-Level Security considered as defense-in-depth (D-06).

## 8. Open Banking abstraction
```ts
interface BankDataProvider {
  readonly id: string;                       // 'manual' | 'nlb' | ...
  listAccounts(consent: ConsentRef): Promise<ProviderAccount[]>;
  fetchTransactions(consent: ConsentRef, q: { accountId: string; from: Date; to: Date }): Promise<ProviderTransaction[]>;
  // consent lifecycle: createConsent / exchangeCode / refresh / revoke
}
```
Provider transactions are mapped into the same *import pipeline* (same normalization, dedupe, review) as files, as an `ImportBatch` with `source = OPEN_BANKING`. Manual import has no dependency on this module. No credentials stored; only OAuth tokens (encrypted) if/when a provider is approved.

## 9. Testing strategy
| Level | Tools | Scope |
|---|---|---|
| Unit | Vitest (+ fast-check) | All domain code; target ≥ 90% lines/branches on `domain/` |
| Component | Vitest + RTL | Forms, tables, formatters, state variants |
| API integration | Vitest + Supertest + real Postgres (`finansii_test`) | Auth, authz, household isolation, imports, persistence, migrations apply cleanly |
| E2E | Playwright | Login, household setup, account creation, import preview, duplicate prevention, dashboard, budget |
| Static | `tsc --noEmit`, ESLint, import-boundary lint | Every change |
CI (GitHub Actions, Phase 1): typecheck → lint → unit → integration (Postgres service) → build → e2e (nightly/PR label).

## 10. Deployment strategy
- **Local dev:** `npm run db:up` (Postgres in Docker), then `npm run dev` (API on :4000 with hot reload, Vite on :5173 proxying `/api`).
- **Containerized stack:** `docker compose --profile app up -d --build` runs Postgres → one-shot `migrate` (migrations + reference seed) → `backend` → `web` (Caddy serving the SPA and proxying `/api`, http://localhost:8080). Only loopback ports are published.
- **Private production:** single host with Docker Compose: `proxy` (Caddy, automatic TLS), `backend`, `postgres` (not published), static frontend built into the proxy image or a volume. Migrations run as a one-shot `prisma migrate deploy` step before backend start. Config from `.env` (not committed) or Docker secrets.
- **Backups:** nightly `pg_dump` → encrypted (age/GPG) → off-host copy; monthly restore drill. Uploaded originals stored on a volume included in backup.
- **Upgrades:** build image → backup → migrate → start → health check; rollback = restore backup + previous image (migrations are forward-only).
- **Future SaaS:** same images behind managed Postgres; add object storage for uploads, job queue, tenant-level rate limits, observability. No code restructure needed if layering rules are respected.
- Hosting location matters for data-protection (see SECURITY.md).

## 11. Decision log (summary)
| ID | Decision | Status |
|---|---|---|
| D-01 | **Revised in Phase 1.** Money is stored as `NUMERIC(19,4)` (Prisma `Decimal`) + currency, exchanged as decimal strings, and calculated as integer minor units (`bigint`) in domain code. Replaces the Phase 0 proposal of `BIGINT` minor units in the database, at the owner's explicit instruction. Rationale: readable/queryable SQL and exact decimals; the bigint domain representation keeps arithmetic deterministic. | Accepted |
| D-02 | Server-side session cookies instead of JWT (`__Host-` cookie in HTTPS, HttpOnly, SameSite=Lax; CSRF via per-session HMAC token header + Origin allow-list) | Implemented |
| D-03 | `shared/` workspace for Zod API contracts (TypeScript source, bundled into the backend by tsup; consumed directly by Vite) | Implemented |
| D-04 | npm workspaces (`shared`, `backend`, `frontend`) | Implemented |
| D-05 | Prisma + hand-written SQL in migrations for CHECKs, partial/expression indexes, triggers | Implemented |
| D-06 | Row-Level Security as defense-in-depth | Open (isolation is enforced in code + composite FKs; RLS deferred to Phase 2) |
| D-07 | Intra-household transfer treatment in personal view | Open — needs owner confirmation before Phase 2 transfers |
| D-08 | Field-level encryption for IBAN/account numbers + blind index | Proposed (Phase 2; Phase 1 stores only `ibanLast4`) |
| D-09 | i18n: English + Macedonian from Phase 1 | Open — **not scaffolded in Phase 1**; UI strings are English literals |
| D-10 | Account privacy model (`SHARED`/`PRIVATE`) | Implemented for visibility; PRIVATE accounts are invisible to everyone but their owner. Treatment in family totals still open |
| D-12 | Registration mode: `invite` (first user, or invitation holder) or `open` (dev only) | Implemented (`REGISTRATION_MODE`, default `invite`) |
| D-16 | Dev/E2E same-origin: the browser only talks to the SPA origin; Vite (dev) or Caddy (compose) proxies `/api`. No CORS headers are emitted; `CORS_ORIGINS` is only the CSRF Origin allow-list | Implemented |
| D-17 | Users may belong to several households; the active household is stored on the session and re-validated against membership on every request | Implemented |
| D-18 | Members cannot be removed while they own accounts (including soft-deleted ones) — reassignment arrives with Phase 2 | Known limitation |

Open questions and risks are tracked in [ROADMAP.md](ROADMAP.md#open-decisions).
