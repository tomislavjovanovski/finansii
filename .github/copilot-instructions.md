# FINANSII — Copilot Instructions

FINANSII is a personal & family finance platform (initial market: North Macedonia, primary currency MKD). Modular monolith: `frontend/` (React + Vite), `backend/` (Express + Prisma), PostgreSQL. Full design lives in `docs/` — read the relevant doc before changing a module and update it in the same change.

## Non-negotiable rules
- **Money**: stored as `NUMERIC(19,4)` (Prisma `Decimal`) + ISO 4217 currency; sent over the API as decimal strings (`{ "amount": "12345.50", "currency": "MKD" }`); calculated in domain code as integer minor units (`bigint`) via the `Money` value object. Never use `number`/float for money, never `parseFloat` on amounts (ESLint enforces the latter).
- **Domain purity**: financial logic (money, categorization, dedupe, transfer detection, budget allocation, analytics) lives in pure TypeScript domain modules with no Prisma/Express/React imports. Deterministic: no `Date.now()`, `Math.random()`, or I/O inside; inject clock/ids.
- **Transfers** between a household's own accounts are never income or expense in consolidated reporting.
- **Tenant isolation**: every query on household data is scoped by `householdId` from the authenticated session — never from client input alone. Add an isolation test for each new endpoint.
- **Imports**: preserve original imported rows untouched; never auto-merge uncertain duplicates; bank reference first, deterministic fingerprint as fallback.
- **No AI dependency** for core features. Categorization, budgeting and insights must work deterministically; insights must show their inputs.
- **Privacy**: never log amounts, descriptions, IBANs, tokens, or file contents. Never store bank passwords/PINs/OTPs. Never scrape bank sites.
- **Data**: synthetic data only. Never commit real bank exports, `.env`, or secrets. Demo data must be flagged `isDemo` and visibly labeled in the UI.

## Engineering rules
- TypeScript `strict: true`; avoid `any` (justify with a comment if unavoidable); prefer `unknown` + Zod narrowing.
- Validate every API input (body, query, params) with Zod at the route boundary; validate env at startup.
- Errors: throw typed `AppError`s; one central Express error handler returns RFC 7807 `application/problem+json`. No ad-hoc `res.status(500)`.
- Schema changes only via Prisma migrations (`prisma migrate dev`); never edit applied migrations.
- Write tests with the feature. A feature is done only when implemented, type-checked, tested, documented and verified. Never claim something works without running it.
- One coherent feature per change. Don't add dependencies without a stated reason; prefer the platform and existing libraries.
- Keep comments for non-obvious intent only. Keep docs (`docs/IMPLEMENTATION_STATUS.md` especially) current.

## Commands
- Database: `npm run db:up` / `db:down` / `db:reset` (Docker Compose, Postgres 16); `npm run db:migrate`; `npm run db:seed`.
- Develop: `npm run dev` (API :4000 + Vite :5173). Containers: `docker compose --profile app up -d --build`.
- Verify before declaring done: `npm run typecheck`, `npm run lint`, `npm test` (needs the DB up), `npm run test:e2e` (set `E2E_CHROME_PATH` if Playwright cannot download browsers).
- New migration: `npm run db:migrate:dev -w backend -- --name <name>`; never edit an applied migration (Prisma blocks destructive resets from AI agents — that is intentional).
- Backend layering: route → service → repository (tenant data requires `householdId`); authorization only through `modules/households/policy.ts`; add household-isolation tests for every new endpoint.
