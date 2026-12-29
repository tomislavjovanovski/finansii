# FINANSII — Product Requirements Document

**Tagline:** Your money. Your clarity.
**Status:** Draft v0.1 (Phase 0) · **Owner:** project owner · **Initial market:** North Macedonia · **Primary currency:** MKD (also EUR and others)

## 1. Vision
A secure platform that helps individuals and families understand, manage and optimize their finances across multiple banks, accounts and currencies — with deterministic, transparent calculations and no mandatory AI.

## 2. Strategy
- **Now:** private application for the owner's own household. One deployment, one or few households.
- **Later:** SaaS. Architecture is multi-tenant-ready (household = tenant) but SaaS features (billing, onboarding, public signup, admin console) are explicitly out of scope until a separate decision.

## 3. Users & personas
| Persona | Needs |
|---|---|
| Household owner (primary) | Whole-family picture, budgets, goals, manage members and data |
| Adult household member | Own accounts and personal view; chooses what to share with the family |
| Viewer (e.g. partner/parent) | Read-only access to shared family data |

## 4. Goals and non-goals
**Goals:** accurate consolidated finances; low-effort import from North Macedonian banks; automatic, explainable categorization; realistic budgets; clear analytics; strong privacy.
**Non-goals (for now):** payments/initiation, investment portfolio tracking, tax filing, multi-user SaaS billing, mobile native apps, PDF import, scraping of bank sites, AI chat (Phase 6).

## 5. Modules and requirements
Priority: **P0** = needed for first usable version (end of Phase 4), **P1** = Phase 5, **P2** = Phase 6+.

### 5.1 Dashboard (P0, Phase 4)
Net position, month income/expense/savings rate, top categories, recent transactions, budget status, goal progress, import freshness. Scope switcher: *Personal* / *Family*. Demo-data banner when applicable.

### 5.2 Personal Finance (P0)
Per-member view of own accounts, transactions, categories and trends.

### 5.3 Family Overview (P0)
Consolidated view across all shared accounts of all members. Internal transfers excluded from income/expense. Per-member contribution breakdown.

### 5.4 Transactions (P0)
Unified list: search, filters (date, account, member, category, merchant, type, status, amount), sort, pagination, manual create/edit, split-free in v1, notes/tags, manual category correction, transfer link/unlink, refund/reversal linking. Types: income, expense, transfer, refund, reversal. Status: pending, completed (posted), cancelled.

### 5.5 Bank Accounts (P0)
Banks, accounts, cards, cash accounts; currency per account; opening balance; ownership by member; visibility (shared with household vs. private to owner); balance reconciliation vs. imported statement balance when provided.

### 5.6 Bank Import Center (P0)
XLSX and CSV. Parsers: NLB, Stopanska Banka, Komercijalna Banka, generic CSV (user-mapped columns). Validate → detect format → preview → commit; incremental imports; duplicate detection; history; error report; manual review queue. Details: [IMPORT_ENGINE.md](IMPORT_ENGINE.md).

### 5.7 Categories & Merchants (P0)
Default category tree (editable), custom categories, merchants with aliases, deterministic rules with priority and confidence, manual corrections that can create rules. Details in [ARCHITECTURE.md](ARCHITECTURE.md#categorization).

### 5.8 Analytics (P0)
Monthly/yearly reports; category and merchant analysis; personal vs family; savings rate; trends; period comparison; CSV export of reports.

### 5.9 Budget Planner (P1)
Smart budget generation, manual overrides, limits, scenarios, planned vs actual. Details: [BUDGET_ENGINE.md](BUDGET_ENGINE.md).

### 5.10 Savings Goals (P1)
Target amount, target date, contributions, progress, required monthly contribution, projected completion.

### 5.11 Financial Insights (P1)
Rule-based, explainable insights (e.g. recurring charge increased, category overspend, low emergency reserve). Each insight shows its inputs and formula. No black-box output.

### 5.12 Household Members (P0)
Invite/manage members, roles (Owner, Admin, Member, Viewer), per-account visibility.

### 5.13 Settings (P0)
Profile, security (password change, sessions), household, base display currency, locale (mk/en), data export, data deletion, demo-data toggle.

## 6. Cross-cutting functional requirements
1. Personal and consolidated family views everywhere reports exist.
2. Multi-bank, multi-account, multi-currency. Amounts keep their original currency; reports convert using stored exchange rates and show the rate/date used.
3. Internal transfers are never income/expense in consolidated reporting (see [Financial rules](ARCHITECTURE.md#financial-domain-rules)).
4. All money is exact: stored as `NUMERIC(19,4)` (Prisma `Decimal`), exchanged over the API as decimal strings, and calculated in domain code as integer minor units — never floating point. All calculations are deterministic, unit-tested and traceable (outputs carry the transaction IDs / inputs that produced them).
5. Original imported data is preserved immutably.
6. Demo data is flagged and visibly distinct from real data.
7. Localization: UI in English and Macedonian (mk) designed-in from Phase 1 (i18n keys), Macedonian content added incrementally. *(Decision D-09)*

## 7. Non-functional requirements
| Area | Requirement |
|---|---|
| Security/Privacy | See [SECURITY.md](SECURITY.md). Privacy by design; least data; no sensitive logging |
| Accuracy | Zero floating-point money math; reconciliation checks on import |
| Performance | Dashboard < 1 s and transaction list < 500 ms for ≤ 200k transactions/household (indexed queries, server-side aggregation) |
| Reliability | Idempotent imports; transactional commits; tested backup & restore |
| Usability | Responsive 360px+; light/dark; WCAG AA; premium minimal fintech look |
| Maintainability | Modular monolith, strict TypeScript, ≥ 90% line coverage on domain modules, docs updated with code |
| Portability | Runs with `docker compose` on a single small VPS or local machine |

## 8. Success criteria (private-use MVP, end of Phase 4)
- Owner imports ≥ 12 months of statements from their banks with zero silent duplicates.
- Consolidated monthly totals reconcile with bank statements (±0 minor units on completed transactions for the same period).
- ≥ 85% of transactions auto-categorized after rules are tuned; every categorization is explainable.
- Household isolation verified by automated tests.

## 9. Constraints and assumptions
- No sample bank exports are available yet; parsers are built against synthetic fixtures and then validated against owner-provided scrubbed headers/samples. See risk R-01.
- Open Banking availability for North Macedonia retail accounts is **unverified** (see [SECURITY.md](SECURITY.md#open-banking-evaluation) and [ROADMAP.md](ROADMAP.md#risks)).
- Initial deployment is single-owner; SaaS compliance obligations are evaluated before any external user is onboarded.

## 10. Out of scope until decided
PDF import, payment initiation, investment tracking, bank-credential-based aggregation (never), native mobile apps, public signup.
