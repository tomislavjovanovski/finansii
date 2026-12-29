# FINANSII

> **Your money. Your clarity.**

Personal & family finance intelligence platform. Initial market: North Macedonia (MKD, with EUR and others). Private-use first; architecture ready for future SaaS.

**Status:** Phase 1 (application foundation) complete — authentication, households, members, bank-account metadata, responsive UI shell. Bank import, transactions, categorization, analytics and budgets are **not built yet** (Phases 2–5). See [docs/IMPLEMENTATION_STATUS.md](docs/IMPLEMENTATION_STATUS.md) for what was verified and how.

## Quick start (development)

Requirements: Node.js ≥ 22, npm ≥ 10, Docker with Compose v2.

```bash
cp .env.example .env              # then set POSTGRES_PASSWORD, SESSION_SECRET and keep DATABASE_URL in sync
npm install
npm run db:up                     # PostgreSQL 16 on 127.0.0.1:5432 (+ the finansii_test database)
npm run db:migrate                # apply Prisma migrations
npm run db:seed                   # reference data: banks (idempotent)
npm run dev                       # API http://localhost:4000 + web http://localhost:5173
```

Open http://localhost:5173, create an account, then create a household. With the default `REGISTRATION_MODE=open` in `.env.example` anyone can register — fine locally, never for a deployment.

**"We could not reach the server" / blank API responses:** another program is probably using port 4000 (check with `curl -i http://localhost:4000/api/v1/health` — FINANSII answers `{"status":"ok"}`). Set `BACKEND_PORT` and `VITE_DEV_API_TARGET` in `.env` to a free port (for example 4010) and restart `npm run dev`. Do not suspend the dev server with Ctrl+Z; a suspended Vite keeps port 5173 and the next start fails (`strictPort`).

Optional synthetic demo household (local only, refuses to run with `NODE_ENV=production`):

```bash
npm run db:seed:demo              # login: demo@finansii.local / demo-password-1234
```

Everything it creates is flagged `isDemo` and shown with a visible **Demo data** badge.

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | API (tsx watch) and web (Vite) together |
| `npm run build` | Production build of backend (tsup bundle) and frontend |
| `npm run typecheck` | `tsc` in every workspace (TypeScript strict) |
| `npm run lint` | ESLint (type-aware) + Prettier check |
| `npm run format` | Prettier write |
| `npm test` | Unit + component + API integration tests (needs `npm run db:up`) |
| `npm run test:e2e` | Playwright E2E against dedicated ports (4100/5174) and the `finansii_test` DB |
| `npm run db:up` / `db:down` / `db:reset` | Start / stop / **wipe** the local PostgreSQL container |
| `npm run db:migrate` | `prisma migrate deploy` |
| `npm run db:migrate:dev -w backend -- --name <name>` | Create a new migration during development |

Integration and E2E tests use `TEST_DATABASE_URL` (the separate `finansii_test` database); they refuse to run if it equals `DATABASE_URL`, and the E2E reset refuses any database whose name does not end in `_test`.

**E2E on platforms Playwright cannot download browsers for** (e.g. Ubuntu 20.04): point it at an installed Chrome/Chromium, e.g. `E2E_CHROME_PATH=/usr/bin/google-chrome npm run test:e2e`.

## Running everything in containers

```bash
# .env must define POSTGRES_PASSWORD and SESSION_SECRET (openssl rand -base64 48)
docker compose --profile app up -d --build     # postgres → migrate (one-shot) → backend → web
open http://localhost:8080
docker compose --profile app down              # add -v to also delete the database volume
```

The `web` container (Caddy) serves the SPA and proxies `/api` to the backend, so the browser sees a single origin. Defaults are for plain-http local use (`COOKIE_SECURE=false`, port 8080 on loopback). For a real deployment: set `SITE_ADDRESS` to your domain (automatic HTTPS), `COOKIE_SECURE=true`, `APP_ORIGIN=https://your.domain`, keep registration closed (`APP_REGISTRATION_MODE` defaults to `invite`; it is deliberately separate from the dev-only `REGISTRATION_MODE` in `.env`), and publish ports 80/443 deliberately. In production mode the API refuses placeholder secrets.

## Repository layout

```
shared/     Zod API contracts + DTO types (single source of truth for API and UI)
backend/    Express 5 + Prisma 7 API, migrations, seeds, integration tests
frontend/   React 19 + Vite + Tailwind 4 + shadcn-style components
tests/e2e/  Playwright specs
docker/     Dockerfiles, Caddyfile, PostgreSQL init
docs/       PRD, architecture, database, API, security, import/budget engines, roadmap, status
```

## Security in one paragraph

Passwords are hashed with argon2id; sessions are opaque HttpOnly cookies whose tokens are stored hashed server-side (nothing sensitive in `localStorage`); state-changing requests need a per-session CSRF token; login and registration are rate-limited; every query on household data is scoped by the household from the session, other households' resources answer `404`, and private accounts are visible only to their owner; logs redact credentials and money; the audit trail is append-only. Details, decisions and **known gaps** (no email verification, no 2FA yet, in-memory rate limiting) are in [docs/SECURITY.md](docs/SECURITY.md#13-phase-1-implementation-status-and-security-decisions).

## Documentation

| Doc | Purpose |
|---|---|
| [Status](docs/IMPLEMENTATION_STATUS.md) | What is done, verified, limited, and next |
| [PRD](docs/PRD.md) | Product scope and requirements |
| [Architecture](docs/ARCHITECTURE.md) | Modular monolith, financial rules, auth, testing, deployment, decision log |
| [Database](docs/DATABASE.md) | Data model, constraints, migrations, deletion policy |
| [API](docs/API_SPECIFICATION.md) | REST API (implemented vs planned) |
| [Security](docs/SECURITY.md) | Threats, controls, privacy, Open Banking evaluation |
| [Import engine](docs/IMPORT_ENGINE.md) | XLSX/CSV bank import, dedupe, transfers (Phase 2) |
| [Budget engine](docs/BUDGET_ENGINE.md) | Deterministic budget allocation (Phase 5) |
| [Roadmap](docs/ROADMAP.md) | Backlog, open decisions, risks |

## Rules of the house

Synthetic data only; never commit real bank exports or secrets (`.gitignore` blocks `.env`, uploads, backups and spreadsheet/CSV files). Engineering rules for contributors and Copilot: [.github/copilot-instructions.md](.github/copilot-instructions.md).
