---
applyTo: "backend/**"
---
# Backend rules (Node.js, Express, TypeScript, Prisma)

- Layout: `src/modules/<module>/{routes,controller,service,repository,domain,schemas}.ts`. Layering: route → controller (Zod parse) → service (use-case, transactions) → repository (Prisma). `domain/` is pure and must not import Prisma, Express or `process.env`.
- Routes live under `/api/v1`. Every route declares: authentication, authorization (household role), and a Zod schema for params/query/body.
- Household scoping is enforced in repositories via a required `householdId` argument; there are no unscoped finders for tenant data.
- Money columns are Prisma `Decimal` (`NUMERIC(19,4)`); convert to/from decimal strings at the DTO boundary only, and to `bigint` minor units inside domain code. Never `number`.
- Use Prisma interactive transactions for multi-write use-cases (import commit, transfer linking, budget save). Make imports idempotent.
- Config: single `config.ts` validated with Zod at boot; fail fast. No `process.env` elsewhere.
- Errors: throw `AppError` subclasses (`ValidationError`, `NotFoundError`, `ForbiddenError`, `ConflictError`); central handler maps to RFC 7807. Return 404 (not 403) for resources in other households.
- Logging: structured (pino) with redaction of `authorization`, cookies, amounts, descriptions, IBANs. Log IDs, not content.
- Security defaults: helmet, strict CORS allow-list, rate limiting on auth and upload routes, argon2id password hashing, upload size/type limits.
- Write an audit log entry for auth events, membership/role changes, imports, deletes and exports.
- Open Banking code only behind the `BankDataProvider` interface; manual import must never depend on it.
