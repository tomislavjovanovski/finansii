# FINANSII — Roadmap, Backlog, Decisions & Risks

Status of each item is tracked in [IMPLEMENTATION_STATUS.md](IMPLEMENTATION_STATUS.md). Definition of done (every task): implemented · type-checked (`strict`) · tested (unit/integration as applicable) · documented · verified by running it · status doc updated.

## 1. Phases
| Phase | Goal | Exit criteria |
|---|---|---|
| 0 | Repo, architecture docs, Copilot rules, env & DB container | Docs reviewed & approved by owner |
| 1 | Platform: frontend + backend + DB + auth + households + shell + design system + CI | Owner can register, log in, create household, navigate shell; isolation tests green |
| 2 | Accounts, import engine, unified transactions, dedupe, history | Import synthetic NLB/Stopanska/Komercijalna/generic files; re-import creates 0 duplicates |
| 3 | Categories, merchants, rules, manual corrections | Auto-categorization with explanations; corrections create rules |
| 4 | Dashboard, analytics, personal/family reports | Reconciled monthly/yearly reports; transfers excluded |
| 5 | Budget engine, goals, insights | Budget invariants property-tested; planned-vs-actual works |
| 6 | Open Banking, sync, AI assistant | Only after go/no-go gate (SECURITY §11) |

## 2. Backlog
Task IDs: `E<epic>-T<n>`. "Dep" = prerequisites. AC = acceptance criteria.

### E1 — Platform foundation (Phase 1)
| ID | Task | Dep | Acceptance criteria |
|---|---|---|---|
| E1-T1 | Workspace & tooling: npm workspaces (`frontend`, `backend`, `shared`), TS strict base config, ESLint (incl. no-explicit-any, import boundaries), Prettier, Vitest, root scripts | — | `npm run typecheck`, `lint`, `test` run from root in a clean clone; CI-ready |
| E1-T2 | Backend skeleton: Express app factory, Zod config, pino logger w/ redaction, request id, helmet/CORS, central RFC 7807 error handler, `/health`, `/ready` | T1 | Integration test: unknown route → problem+json; invalid env fails boot; logger redaction test passes |
| E1-T3 | Money & currency domain lib (`Money`, ISO 4217 exponents, parse/format, add/sub/negate/allocate, convert with rational rate + half-even) | T1 | ≥ 95% coverage; property tests: associativity, allocate sums exactly; no `number` in public API |
| E1-T4 | Prisma setup + first migration: `User`, `Session`, `Household`, `HouseholdMember`, `AuditLog` (+CHECKs, citext) | T2 | `prisma migrate deploy` on empty DB OK; schema matches DATABASE.md; audit table append-only grants documented |
| E1-T5 | Authentication: register (private mode/first-user), login, logout, me, password change, session list/revoke, argon2id, CSRF, rate limits, audit events | T4 | Integration tests: success/failure paths, lockout/backoff, CSRF rejection, session revocation, cookie flags; no secrets in logs |
| E1-T6 | Household & members + authorization policy (`can()`), roles, last-Owner protection, active household | T5 | Tests for each role/action matrix; role changes audited |
| E1-T7 | Household isolation test harness (two-household fixture + helper asserting 404 across endpoints) | T6 | Harness used by every later endpoint test; CI fails if an endpoint is untested (route registry check) |
| E1-T8 | Frontend skeleton: Vite, Tailwind, shadcn/ui, Router, TanStack Query, API client (typed from shared Zod), theming (light/dark), i18n scaffolding (D-09) | T1 | App builds; theme toggle persists; typecheck clean |
| E1-T9 | Design system & app shell: tokens, typography, navigation for 13 modules (stubs only for existing screens), responsive layout, demo-data badge component, empty/loading/error patterns | T8 | Visual check desktop + 360px; RTL tests for nav & theme; axe a11y smoke passes |
| E1-T10 | Auth & household-setup screens wired to API | T5, T6, T9 | Playwright: register → login → create household → land on dashboard shell |
| E1-T11 | Docker: backend & frontend Dockerfiles (non-root, multi-stage), compose profile `app`, Caddy proxy config, migration one-shot | T2, T8 | `docker compose --profile app up` serves SPA + API over proxy; health checks green |
| E1-T12 | CI pipeline: typecheck, lint, unit, integration (Postgres service), build, gitleaks, `npm audit` | T1, T4 | Pipeline green on main; secrets scan blocks a planted fake key |

### E2 — Accounts & Import Center (Phase 2)
| ID | Task | Dep | AC |
|---|---|---|---|
| E2-T1 | Migration: `Bank`, `BankAccount`, `Transaction`, `ImportBatch/File/Row`, `ExchangeRate`; seed banks | E1-T4 | Migrates clean; DATABASE.md updated |
| E2-T2 | Accounts API + UI (types, currency, owner, visibility, opening balance, IBAN encryption + blind index) | E2-T1, E1-T7 | Isolation + visibility tests; IBAN never returned in full unless allowed; field-encryption unit tests with key rotation |
| E2-T3 | Transactions API + list UI (filters, pagination, manual CRUD, sign/type validation) | E2-T1 | Unit tests for type/sign rules; list < 500 ms on 200k seeded rows |
| E2-T4 | File intake: upload validation (size, magic bytes, zip guards, encoding), storage, SHA-256, retention job | E2-T1 | Abuse-fixture tests (oversize, spoofed ext, zip bomb, path-like name) all rejected safely |
| E2-T5 | Parser framework + registry + generic CSV parser with column mapping + amount/date normalizers | E2-T4, E1-T3 | Table tests for number/date formats; no float parsing; golden fixtures |
| E2-T6 | Bank parsers: NLB, Stopanska, Komercijalna (XLSX+CSV) against owner-confirmed header samples | E2-T5 | Each parser: detect + parse tests on synthetic fixtures; owner validates on own scrubbed headers (**blocked by R-01 input**) |
| E2-T7 | Fingerprint, dedupe decision table, incremental import logic | E2-T5 | Decision-table tests for rows 1–6; property: re-import ⇒ 0 new rows |
| E2-T8 | Preview & commit pipeline (transactional, idempotent), reconciliation, error report CSV | E2-T7, E2-T3 | Integration: preview persists nothing as tx; commit idempotent; crash mid-commit leaves nothing |
| E2-T9 | Transfer detection & linking (+ unlink UI) | E2-T8 | Unit + property tests; ambiguous ⇒ review; consolidated totals exclude transfers |
| E2-T10 | Import Center UI: upload, format detection, preview, review queue, history | E2-T8 | Playwright: import preview + duplicate prevention flows |
| E2-T11 | Refund/reversal/pending handling & linking | E2-T3 | Tests for R3 rules incl. pending→completed update |

### E3 — Categories, merchants, rules (Phase 3)
| ID | Task | Dep | AC |
|---|---|---|---|
| E3-T1 | Migration + seed default categories & built-in MK merchant rules (synthetic/public knowledge only) | E2-T1 | Seed idempotent |
| E3-T2 | Text normalizer (Cyrillic↔Latin fold, noise stripping) shared with import | E2-T5 | Table tests on mixed-script merchant names |
| E3-T3 | Categorization engine (manual > merchant > rules > builtin), confidence, explanation | E3-T2 | Unit tests per priority/tie-break; deterministic ordering |
| E3-T4 | Categories/Merchants/Rules API + UI; rule dry-run preview & apply | E3-T3 | Isolation tests; apply never overrides manual |
| E3-T5 | Manual correction flow + "create rule from correction"; review queue UI | E3-T4 | Playwright: correct → rule created → later import categorized |
| E3-T6 | Integrate with import preview & commit | E3-T3, E2-T8 | Imported tx get source/confidence persisted |

### E4 — Dashboard & analytics (Phase 4)
| ID | Task | Dep | AC |
|---|---|---|---|
| E4-T1 | Analytics domain: income/expense/savings-rate aggregations (transfers excluded, refunds netted, multi-currency conversion basis) | E2-T9, E2-T11 | Unit + property tests; traceability returns tx IDs |
| E4-T2 | Analytics API (summary, categories, merchants, trends, comparison, trace) with scope=personal or family | E4-T1 | Isolation & visibility (PRIVATE accounts) tests; query plans use indexes |
| E4-T3 | Exchange rates: manual entry/import + conversion in reports | E2-T1 | Rate date fallback tested |
| E4-T4 | Dashboard UI (cards, charts, recent, scope switcher, demo badge) | E4-T2, E1-T9 | Playwright dashboard flow; charts have table alternative |
| E4-T5 | Personal vs Family views, member breakdown, monthly/yearly reports, CSV export (injection-safe) | E4-T2 | Export test for formula-prefixed cells |
| E4-T6 | Demo data seed (synthetic, `isDemo`) + UI separation | E1-T9 | Demo never mixed into real totals without label |
| E4-T7 | Reconciliation view (balance vs statement) | E2-T8 | Mismatch surfaced with gap |

### E5 — Budget, goals, insights (Phase 5)
| ID | Task | Dep | AC |
|---|---|---|---|
| E5-T1 | Recurring payment detection + manual management | E4-T1 | Detection unit tests (cadence, amount tolerance) |
| E5-T2 | Savings goals: model, contributions, progress, projection, UI | E2-T9 | Contribution uniqueness per transaction; progress math tests |
| E5-T3 | Budget engine domain (waterfall, reductions, rounding) | E5-T1, E5-T2 | All BUDGET_ENGINE §7 property tests pass |
| E5-T4 | Budget API + planner UI (generate, edit, limits, scenarios, promote) | E5-T3 | Over-allocation rejected (422); manual lines preserved on regenerate |
| E5-T5 | Planned vs actual + alerts | E5-T4 | Refund/reversal/pending/transfer cases tested |
| E5-T6 | Insights engine (rule-based with evidence) + UI | E5-T5 | Each insight exposes inputs/formula; no insight without evidence |

### E6 — Open Banking & AI (Phase 6, gated)
| ID | Task | Dep | AC |
|---|---|---|---|
| E6-T0 | **Research gate**: complete SECURITY §11 checklist from NLB Developer Portal; legal route decision | — | Written go/no-go recorded in SECURITY.md |
| E6-T1 | `BankDataProvider` abstraction + mock provider + consent model | E6-T0, E2-T8 | Provider output flows through import pipeline in tests |
| E6-T2 | NLB adapter (sandbox only) if go | E6-T1 | Sandbox contract tests; tokens encrypted; revocation works |
| E6-T3 | Scheduled sync with dedupe | E6-T1 | Idempotent repeated syncs |
| E6-T4 | Optional AI assistant (opt-in, no raw data leaves without consent) | E5-T6 | Core features unaffected when disabled |

### Cross-cutting (schedule alongside)
| ID | Task | When |
|---|---|---|
| X-1 | 2FA (TOTP) + recovery codes | Before any exposure beyond localhost/VPN (Phase 1–2) |
| X-2 | Backup/restore scripts + first restore drill | End of Phase 2 |
| X-3 | Row-Level Security decision/implementation (D-06) | Phase 1 decision, implement Phase 2 |
| X-4 | Legal/privacy review for SaaS | Before any external user |
| X-5 | i18n: Macedonian translations | Incremental |
| X-6 | Batch rollback of committed imports | Phase 3 |

## 3. Open decisions
| ID | Question | Recommendation | Needed by |
|---|---|---|---|
| D-01 | Money storage | **Revised (Phase 1, owner instruction):** `NUMERIC(19,4)`/Prisma `Decimal` in the DB, decimal strings in the API, `bigint` minor units in domain code | ✅ decided |
| D-02 | Session cookies vs JWT | Sessions | ✅ implemented |
| D-03 | `shared/` contracts workspace vs duplicating types | Shared workspace | ✅ implemented |
| D-04 | Package manager | npm workspaces | ✅ implemented |
| D-06 | RLS defense-in-depth | Yes, after core schema stable | Phase 2 start (code-level + composite-FK isolation is in place) |
| D-07 | Intra-household transfers in a member's personal view | Show as transfer, not expense | **Owner confirm before E2-T9/E4-T1** |
| D-08 | Field-level IBAN encryption | Yes | Phase 2 (E2-T2) |
| D-09 | i18n (en + mk) from start | Yes — **not done in Phase 1**; schedule as first task of Phase 2 or accept English-only until later | Owner decide |
| D-10 | PRIVATE accounts: do totals appear in family aggregates? | Opt-in per account (default: private accounts excluded from family totals but shown as "hidden amount") | Phase 2 (visibility itself is implemented) |
| D-11 | Exchange-rate source for MKD/EUR | Manual/CSV entry of NBRNM reference rates first; automation later (check terms) | Phase 4 |
| D-12 | Registration mode | Invite/first-user only | ✅ implemented (`REGISTRATION_MODE`) |
| D-13 | Hosting target & region for private prod | EU/MK VPS with disk encryption | Before first deploy |
| D-14 | Repo is not under Git yet | Initialize Git, protect `main`, add gitleaks hook | **Now — still open; nothing is committed** |
| D-15 | Which banks/account types does the owner actually use first? | Prioritize those parsers | Phase 2 start |

## 4. Risks
| ID | Risk | Impact | Likelihood | Mitigation |
|---|---|---|---|---|
| R-01 | No real sample exports; bank formats unknown/undocumented and may change | Parsers wrong or brittle | High | Owner provides **scrubbed headers + 3–5 fake-edited rows**; versioned parser keys; detect() + fail-safe preview; generic CSV fallback |
| R-02 | Open Banking not available/legal for private MK retail use; NLB portal unverified (DNS failure in Phase 0) | Phase 6 blocked | Medium–High | Manual import is primary; research gate E6-T0; provider abstraction only |
| R-03 | Duplicate/over-merge errors in imports | Wrong balances, lost trust | Medium | Conservative decision table, review queue, reconciliation, property tests, rollback |
| R-04 | Floating-point/rounding bugs in money | Incorrect figures | Low (by design) | bigint Money lib, lint rule banning `number` money, property tests |
| R-05 | Cross-household data leakage when SaaS | Severe | Low–Med | Mandatory `householdId` repos, isolation harness, RLS, pen-test before SaaS |
| R-06 | Sensitive data leaks via logs/backups/uploads | Privacy breach | Medium | Redaction tests, encrypted backups, upload hardening, secret scanning |
| R-07 | Malicious or malformed XLSX (zip bomb, formulas) | DoS / injection | Medium | Zip guards, size limits, no formula evaluation, worker limits, safe library (not stale SheetJS npm) |
| R-08 | Legal/regulatory: MK data-protection law, financial regulation if SaaS | Blocks commercialization | Medium | Counsel review (X-4) before external users; keep private until then |
| R-09 | Multi-currency conversion ambiguity | Misleading totals | Medium | Store native + rate basis, show conversion date, tests |
| R-10 | Scope creep from broad brief | Delays | High | Phase gating, one feature at a time, owner approval per phase |
| R-11 | Categorization quality for Cyrillic/Latin merchant names | Poor UX | Medium | Normalizer with transliteration, editable rules, review queue |
| R-12 | Single-owner key/backup loss | Permanent data loss | Medium | Separate key custody, restore drills |
| R-13 | Dependency vulnerabilities | Security | Medium | Few deps, audit in CI, pinned versions |

## 5. Phase 1 outcome (backlog E1)

| Task | Result |
|---|---|
| E1-T1 Workspace & tooling | ✅ npm workspaces, strict TS 6.0, type-aware ESLint (incl. `parseFloat` ban and domain-purity import rule), Prettier, Vitest |
| E1-T2 Backend skeleton | ✅ config validation, redacting logger, RFC 7807 handler, health/ready |
| E1-T3 Money & currency lib | ⏳ **Not done.** Only decimal-string schemas (`shared`) and a display formatter (`frontend`) exist. Moved to the start of Phase 2 as **E2-T0** (needed before any arithmetic) |
| E1-T4 Prisma + first migration | ✅ plus Bank/BankAccount/HouseholdInvitation, hand-written CHECKs, composite FK, audit trigger |
| E1-T5 Authentication | ✅ except 2FA (X-1, still open) |
| E1-T6 Households, members, policy | ✅ |
| E1-T7 Isolation harness | 🟡 Isolation suite and unauthenticated-endpoint table exist; the "fail CI if an endpoint lacks an isolation test" route-registry check does not |
| E1-T8 Frontend skeleton | 🟡 done except i18n scaffolding (D-09) |
| E1-T9 Design system & shell | ✅ (no automated axe a11y check yet) |
| E1-T10 Auth & household screens | ✅ Playwright covers register/login/logout/household |
| E1-T11 Docker | ✅ images, compose `app` profile, Caddy proxy, migrate job |
| E1-T12 CI pipeline | ⏳ **Not done** (no Git repository yet, D-14) |

## 6. Proposed Phase 2 start (awaiting approval)
1. **E2-T0** Money/currency domain library (from E1-T3) with property tests.
2. Decide D-07, D-09, D-10, D-15; provide scrubbed bank headers (R-01).
3. **E1-T12** CI + Git (D-14) so every following task is gated.
4. E2-T1 migration (Transaction, ImportBatch/File/Row, ExchangeRate), E2-T2 account field encryption (IBAN) and member-removal/account-reassignment flow (D-18), then the import pipeline (E2-T4 → E2-T8).
5. Optional hardening in parallel: 2FA (X-1), RLS (D-06), DB role separation, route-registry isolation check.

## 7. Recommended next steps
1. Owner reviews Phase 1, answers **D-07, D-09, D-10, D-14, D-15**, and approves Phase 2.
2. Initialize Git (D-14) and commit.
3. Owner (or a browser-enabled session) completes the NLB portal checklist (SECURITY §11) — informational, not blocking.
4. Owner supplies scrubbed statement headers for banks in use (R-01) — needed by E2-T6.
