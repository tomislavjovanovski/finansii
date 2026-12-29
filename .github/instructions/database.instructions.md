---
applyTo: "backend/prisma/**"
---
# Database rules (PostgreSQL, Prisma)

- Every change is a Prisma migration committed with the schema change. Never edit an applied migration; add a new one. Review generated SQL.
- Money columns: `Decimal @db.Decimal(19, 4)` + `currency Char(3)` (decision D-01, revised in Phase 1). Never `Float`. Add `CHECK` constraints (raw SQL in migration) where Prisma cannot express them (e.g. `amount <> 0`, `currency ~ '^[A-Z]{3}$'`). Use a composite FK `(childId, householdId) → parent(id, householdId)` when a child must belong to the same household as its parent (see `BankAccount.owner`).
- Primary keys: `uuid` (`@default(uuid(7))`). Timestamps: `createdAt`, `updatedAt` (`timestamptz`). Bank booking/value dates: `Date` (`@db.Date`), not timestamps.
- Every household-owned table has a non-null `householdId` FK and an index starting with `householdId`. Composite uniques include `householdId` or an owner-scoped parent.
- Deletion: financial history is never hard-deleted by cascade from a user action. Use `onDelete: Restrict` for accounts/transactions/imports, soft delete (`deletedAt`) for user-facing deletes, `Cascade` only for pure child rows (e.g. `ImportRow` → `ImportFile`).
- Imported raw data (`ImportRow.raw`) is immutable after creation.
- Index for the access patterns in `docs/DATABASE.md`; justify new indexes in the migration description.
- Seeds contain synthetic data only and mark records `isDemo = true`.
- Keep `docs/DATABASE.md` in sync with `schema.prisma`.
