# FINANSII — Implementation Status

_Last updated: 2026-12-29 · Current phase: **Phase 1 implemented — awaiting owner review before Phase 2**_

Legend: ✅ done & verified · 🟡 done, partially verified or with a stated limitation · ⏳ not started · ⛔ blocked

## Phase 2 — Financial intelligence (in progress; the Phase 1 sections below are not yet rewritten)

| Step | Status | Notes |
|---|---|---|
| 1. Import engine (CSV, XLSX, **XLS**), preview, duplicate detection, history | ✅ | NLB parser verified against **one** real export (payment-account turnover report, `.xls`); other NLB reports are not covered. See [IMPORT_ENGINE.md](IMPORT_ENGINE.md). |
| 2. Categorization and transfers | 🟡 | Deterministic engine, built-in keyword pack, merchants, rules, manual corrections, transfer detection, and the Categories & Merchants UI are working and verified on real data. UI tests and the docs pass are still open. |
| 3. Dashboard and analytics | 🟡 | Personal Finance, Family Overview and Dashboard share one engine: [ANALYTICS.md](ANALYTICS.md). Unit, API-isolation and E2E coverage added. Comparison, drill-down, export and trace are not built. |
| 2b. Learning, tags, foreign income | ✅ | Review groups with one-click mapping that learns a tag; tags per category; cross-currency conversions (suggest, confirm, rate) with converted money counted as labelled income; foreign-income tracker. Verified on synthetic data end to end (E2E run in a browser) and by API tests. |
| 2c. Declared monthly foreign income | ✅ | Declare once, per-month corrections, replaced by real transactions, payments marked as converted, tracker. Migration `20261230110000_foreign_income` (3 tables, CHECKs, a currency trigger). Covered by 8 schedule unit tests and 13 API tests, plus a browser run. |
| 4. Savings goals | ⏳ | Not started. |
| Macedonian UI (default) + English | 🟡 | Infrastructure, layout, auth, settings, accounts, dashboard, transactions, categorization and analytics are translated. **Import Center, the members page and the invite dialog are still English.** |

## Phase 0 — Foundation ✅
Design documents, Copilot instructions, `.env.example`, PostgreSQL Docker setup. Open decisions and risks: [ROADMAP.md](ROADMAP.md).

## Phase 1 — Application foundation

| Requirement | Status | Evidence |
|---|---|---|
| Monorepo (`shared`, `backend`, `frontend`), strict TypeScript, ESLint, Prettier, env validation, central error handling | ✅ | `npm run typecheck`, `npm run lint` clean (TypeScript 6.0 strict + `noUncheckedIndexedAccess`; type-aware ESLint with a `parseFloat` ban and a domain-purity import rule) |
| PostgreSQL + Prisma, migrations, seed, health checks | ✅ | 2 migrations apply to an empty DB (dev and test); `prisma migrate diff` shows no drift; `/health`, `/ready` tested |
| Entities: User, Session, Household, HouseholdMember, HouseholdInvitation, Bank, BankAccount, AuditLog; Decimal money; indexes, constraints, ownership | ✅ | [DATABASE.md §0](DATABASE.md); CHECKs, partial/expression unique indexes, composite ownership FK, audit trigger — each exercised by integration tests |
| Registration, login, logout, password hashing, sessions, authorization middleware, validation, rate limiting, secure cookies | ✅ | 26 auth integration tests; decisions in [SECURITY.md §13](SECURITY.md) |
| No tokens in `localStorage` | ✅ | HttpOnly cookie; CSRF token held in memory only; E2E test asserts web storage holds only the theme preference |
| Households, invitation foundation, roles, personal (PRIVATE) and shared accounts, server-side authorization, household isolation | ✅ | 30 isolation tests + 52 household/member/account tests |
| Responsive UI: sidebar, top bar, user menu, light/dark, dashboard shell, reusable components, loading/error/empty states, placeholders for 13 modules | ✅ | 21 frontend tests; visual check of light, dark and 360 px mobile screenshots (no horizontal overflow) |
| Demo data clearly labeled | ✅ | `isDemo` flag + persistent **Demo data** badge; dashboard shows only real counts and "not available yet" placeholders — no invented figures |
| API: auth, current user, households, members, banks, accounts | ✅ | [API_SPECIFICATION.md §0](API_SPECIFICATION.md) |
| Tests: unit, API integration, authorization, isolation, Playwright | 🟡 | See results below. Playwright was last run **before** the final lint/docs edits and is deliberately **not re-run in this round** (owner request) |
| Docker Compose: dev DB persistence, migrations, health checks | ✅ | Dev database volume persists; full `app` profile verified (see "Containers" below) |
| README + this document | ✅ | |

### Test results (run 2026-12-29)

| Suite | Command | Result |
|---|---|---|
| Type check (3 workspaces) | `npm run typecheck` | ✅ clean |
| Lint + format | `npm run lint` | ✅ clean |
| `shared` unit | `npm test -w shared` | ✅ 21 / 21 |
| `backend` unit + API integration (real PostgreSQL) | `npm test -w backend` | ✅ 108 / 108 |
| `frontend` component/unit | `npm test -w frontend` | ✅ 21 / 21 |
| Playwright E2E (Chrome 150) | `E2E_CHROME_PATH=/usr/bin/google-chrome npm run test:e2e` | 🟡 15 passed, 4 skipped by design (project-specific specs), 0 failed on the last run; **not re-run after final edits — skipped by request** |
| Mutation check | removed `householdId` from the account visibility filter | ✅ isolation suite failed (3 tests) as it should; change reverted |

Playwright cannot download browsers for Ubuntu 20.04, so E2E uses `E2E_CHROME_PATH` pointing at the system Chrome.

### Containers
✅ **Verified 2026-12-29** with `docker compose --profile app up -d --build --wait` in an isolated throwaway project (own volume and ports; torn down afterwards, dev database untouched):

| Check | Result |
|---|---|
| Startup order postgres → `migrate` (one-shot) → `backend` → `web` | ✅ all healthy; `migrate` exited 0 (migrations applied, banks seeded) |
| SPA served by Caddy, including deep links (`/accounts` → `index.html`) | ✅ 200 |
| `/api/v1/ready` through the proxy | ✅ `{"status":"ready"}` |
| Security headers (CSP with `script-src 'self'`, `X-Frame-Options: DENY`, `nosniff`, referrer policy, `Cache-Control: no-cache` for HTML) | ✅ present |
| First user registers; session cookie is `HttpOnly`; household creation needs the CSRF token (403 `CSRF_TOKEN` without it) | ✅ |
| Seeded banks readable through the API | ✅ NLB_MK, STOPANSKA, KOMERCIJALNA, CASH, OTHER |
| Registration closed after the first user (`invite` mode) | ✅ 403 `REGISTRATION_CLOSED` — **after fixing a defect found here**, see below |
| Backend logs contain no passwords or emails | ✅ |
| Only the web port is published, on loopback; API and database are not published by the app profile | ✅ |

**Defect found and fixed during this check:** the compose file read `REGISTRATION_MODE` from the shared `.env`, so the development value `open` silently leaked into the container stack and allowed a second registration. The stack now uses a separate `APP_REGISTRATION_MODE` (default `invite`).

Notes:
- `npm ci` inside the image builds is slow on this machine (~10 min per image) and the first attempt failed with a network `ETIMEDOUT`; the Dockerfiles now set npm fetch retries/timeouts. A rebuild with warm layers is fast.
- Not verified: HTTPS/automatic certificates (`SITE_ADDRESS=<domain>`), because that needs a public domain; `COOKIE_SECURE=true` behavior is covered by unit tests only.
- The Playwright E2E suite was **not** run against the containers.

### Commands
See [README.md](../README.md#commands).

### Migrations
| Migration | Purpose |
|---|---|
| `20261229145313_init` | Schema + hand-written CHECK constraints, partial/expression unique indexes, audit-log immutability trigger |
| `20261229145618_invitation_inviter_nullable` | `HouseholdInvitation.invitedByMemberId` nullable with `SET NULL` (an inviter can leave without losing the invitation history) |

The first migration was **not** edited after application; the nullable change is a separate migration. (Prisma also refused a destructive `migrate reset` from an AI agent without explicit consent — that guard was respected.)

### Decisions made or changed in Phase 1
- **Money storage changed** from the Phase 0 proposal (`BIGINT` minor units) to `NUMERIC(19,4)` / Prisma `Decimal`, per the Phase 1 brief. API uses decimal strings; domain code will convert to `bigint` minor units. Documented as D-01 (revised) in ARCHITECTURE, DATABASE, API and the Copilot instructions.
- TypeScript 6.0 and Prisma 7.10 chosen deliberately over the newest majors (TypeScript 7 is unsupported by typescript-eslint; the Prisma 8 CLI does not match the 7.x client).
- Additional entity `HouseholdInvitation`; additional endpoints for accepting/listing/revoking invitations (documented).
- Same-origin design: no CORS headers; Vite/Caddy proxy `/api`.
- shadcn/ui primitives are written in-repo (the CLI needs interactive network setup).

### Known limitations
1. **Money library (E1-T3) not built** — only decimal-string validation and a display formatter. First task of Phase 2.
2. **No Git repository and no CI** (D-14, E1-T12). Nothing has been committed.
3. **No 2FA, email verification, password reset**; breached-password check is a tiny local list. Registration is closed by default (`invite` mode); `.env.example` sets `open` for local development only.
4. **No i18n scaffolding** (D-09) — UI strings are English.
5. Rate limiting is in-memory and per process.
6. A member who owns accounts (even soft-deleted ones) cannot be removed; reassignment comes in Phase 2 (D-18).
7. Invitations have no email delivery: the owner copies a link (shown once).
8. `npm audit`: 4 high advisories, all transitive dependencies of the **Prisma CLI** (`effect`, `mysql2`), i.e. dev/migration tooling that is not in the runtime backend image; the fix requires Prisma 8, which is not compatible with the 7.x client yet. Re-check when a matching client ships.
9. Production frontend bundle is ~900 kB (≈266 kB gzip); route-level code splitting is a later optimization.
10. No automated accessibility (axe) checks yet; semantic markup, labels, focus rings, skip link and dialog semantics are in place.
11. The `tests/e2e` suite shares the `finansii_test` database with the integration tests — run them one after the other, not concurrently.

### Proposed Phase 2 tasks
See [ROADMAP.md §6](ROADMAP.md): E2-T0 Money library → decisions D-07/D-09/D-10/D-15 → Git + CI → migration for Transaction/Import tables and IBAN field encryption → import pipeline.

## Later phases
Phases 2–6: not started (no imports, transactions, categorization, analytics, budgets, Open Banking or AI exist).
