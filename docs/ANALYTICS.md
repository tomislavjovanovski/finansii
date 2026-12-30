# FINANSII — Analytics (Personal Finance, Family Overview, Dashboard)

Status: **implemented** — one engine, three screens. Code: [`backend/src/modules/analytics/`](../backend/src/modules/analytics) (pure core in `domain/aggregate.ts`), UI in [`frontend/src/features/analytics/`](../frontend/src/features/analytics).

## Scope: whose money is in a figure

| Scope | Accounts included | Used by |
|---|---|---|
| `personal` | The requesting member's own accounts, shared **and** private | Personal Finance, Dashboard (Personal) |
| `family` | The household's **shared** accounts only | Family Overview, Dashboard (Family) |

Private accounts are never part of a family figure and are never visible to another member (decision D-10). The rule lives in one place (`AnalyticsService.accountScope`). An `accountId` filter that is outside the chosen scope — or in another household — is `404`.

## Definitions

All amounts are exact: the database `NUMERIC(19,4)` → `bigint` minor units → decimal strings in the API. No floating point is used in any calculation. (The charts convert to a JS number **for drawing only**; labels, tooltips and tables show the exact strings.)

| Figure | Definition |
|---|---|
| **Counted transactions** | `COMPLETED` only. `PENDING` is reported as `pendingCount`; `CANCELLED` is ignored. |
| **Income** | Σ `INCOME` amounts, minus negative `REVERSAL`s |
| **Expenses** | −Σ `EXPENSE` amounts, minus `REFUND`s and positive `REVERSAL`s (a refund lowers spending). Shown as a positive number. |
| **Transfers** | Never income or expense. Reported as `transfersExcluded` (count and gross outflow) so nothing is hidden. |
| **Net cash flow** | income − expenses. It is the period's cash flow, **not** a bank balance. |
| **Saved** | Net transfers on `SAVINGS` accounts (inflows minus outflows) |
| **Savings rate** | saved ÷ income as a percentage with one decimal (round-half-even, integer arithmetic); `null` when income is zero |
| **Categories** | Spending by category (leaf category with its parent name); share = category ÷ total expenses. Uncategorized spending is its own row and is also reported as `uncategorized`. |
| **Merchants** | Top 10 merchants by spending (only transactions that have a merchant) |
| **Trend** | Income and expenses per **day** when the period is ≤ 62 days, otherwise per **month**; empty periods are included so the chart is continuous |

**Currencies are never added together.** A request is answered in one currency: the one asked for, else the household's base currency if it has transactions in the period, else the first available. The response lists every currency present (`currencies`) so the UI can offer a switch. There is no conversion.

## API

`GET /analytics/overview?scope=personal|family&from=YYYY-MM-DD&to=YYYY-MM-DD[&currency=XXX][&accountId=…]`

- Authenticated and household-scoped; the household and member come from the session, never from the request.
- `from`/`to` required, `from ≤ to`, at most 5 years. Anything else is `400`. More than 100 000 rows in the period is `409 RANGE_TOO_LARGE`.
- Response shape: `AnalyticsOverviewDto` in [`shared/src/analytics.ts`](../shared/src/analytics.ts).

## Not in this step

Period-over-period comparison, merchant drill-down, CSV export, per-member breakdown, net worth/balances, and the "trace" endpoint listing the transactions behind a figure (R7) are **not built yet**. Savings from savings *goals* arrive with Step 4.

## Testing

- Unit: `domain/aggregate.test.ts` — every type, transfers, refunds/reversals, savings, rate, ranking, trend buckets (incl. year boundary), determinism.
- API/isolation: `tests/analytics.test.ts` — exact figures, private vs family vs personal, currencies, categories, validation, other households, anonymous.
- E2E: a new household sees real zeros on the dashboard (`tests/e2e/responsive.spec.ts`).
