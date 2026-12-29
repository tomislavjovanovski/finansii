---
applyTo: "**/*.test.ts,**/*.test.tsx,tests/**,**/*.spec.ts"
---
# Testing rules (Vitest, React Testing Library, Playwright)

- **Unit tests (Vitest)** are mandatory for: money/currency math, categorization, duplicate detection, transfer detection, budget allocation, analytics aggregations. Domain tests are table-driven and pure (no DB, no clock, no network).
- Use property-based tests (`fast-check`) for invariants: allocations never exceed available funds; allocation sums are exact; money add/sub is associative; transfers never affect consolidated income/expense.
- **Integration tests** run the Express app against the `finansii_test` database (`TEST_DATABASE_URL`) with real migrations. Cover authentication, authorization, household isolation (user of household A gets 404 for household B resources), import persistence and idempotency.
- **E2E (Playwright)**: login, household setup, account creation, import preview, duplicate prevention, dashboard, budget workflow. Use fixtures, not production data.
- **Fixtures** are synthetic and live in `tests/fixtures/synthetic/`. Never copy real bank exports, even redacted, without explicit owner approval and scrubbing.
- Tests must be deterministic: inject clocks and id generators; no sleeps; no test order dependence; each test cleans up its own data.
- Assert behavior, not implementation. Don't test constants, re-exports or framework behavior.
- Bug fix = failing test first.
