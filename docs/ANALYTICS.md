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

## Income in another currency (conversions)

Example: income arrives in a USD account, and from time to time part of it is converted into MKD. That produces two transactions in two accounts: a USD outflow and an MKD inflow.

1. **Detection.** The app proposes the pair when the two sides are in different currencies, a day or two apart (same day preferred), and at least one description carries exchange wording (for instance "…во друга валута", "exchange"). Conversions are **always suggestions**: the amounts differ by an unknown rate, so nothing is confirmed automatically. You confirm them under Transactions → Transfers, which also shows the implied rate.
2. **Rate.** Computed from your own two amounts with integer arithmetic (`impliedRate` in `shared/src/money.ts`). No exchange-rate service is used.
3. **Treatment (decision):** the receiving side counts as **income in its own currency, labelled "converted"**; the sending side is neither income nor expense. The two currencies are never added together, so the original USD income and the converted MKD are never double counted. In the MKD view the converted part is shown separately (`summary.incomeConverted`, `conversionsIn`); in the USD view the converted amount appears as `conversionsOut`.
4. **Privacy.** A pair counts as a conversion only when **both** accounts are inside the chosen scope. A conversion into an account outside the scope (e.g. a private account in the family view) is treated as an ordinary transfer, so no amount from a hidden account is revealed.

### Declared monthly foreign income (no foreign statement needed)

If the foreign account is not imported, income can be **declared once**: name, currency, amount, day of month, a start month and an optional end month. It is stored as a `ForeignIncomeSource` (`backend/src/modules/foreign-income/`), with `ForeignIncomeMonth` for single-month corrections and `ForeignConversion` for payments marked as converted.

- **Counting.** Each month from the start month has one occurrence on the due day (29–31 mean the last day of shorter months). It counts as **income in its own currency** (reports show it as `summary.incomeDeclared`). A month whose due date is in the future is `upcoming` and never counted. A source with an account filter on the report is excluded, because it belongs to no account.
- **Corrections.** A month can be changed, or set to 0 when nothing arrived.
- **No double counting.** If real (imported or manual) income in that currency exists in the same scope for a month, the declared amount for that month is `replaced` and not counted. A payment that is itself marked as converted is not "real foreign income".
- **Converted payments.** On an incoming payment in another currency the person states how much of the foreign income it used. The payment stays ordinary income, is labelled as converted (`incomeConverted`, `conversionsIn`), and feeds the tracker: converted amount, implied rate, and what the spending is worth. A payment already linked as a transfer cannot also be marked (`409 ALREADY_LINKED`), so it is never counted twice.
- **Privacy.** Sources are `SHARED` or `PRIVATE` like accounts: private ones appear only in the owner's personal figures and never in family totals, lists or on a payment seen by someone else.
- **Limits.** Between the declared amount and real transactions the app trusts real transactions; if a month has both a real USD income and other declared USD income, the declared one yields for that month (adjust or remove it in that case).

### Foreign-income tracker

`GET /analytics/foreign-income?scope&from&to` answers "from my $3,500, how much did I convert and spend?". Per foreign currency it returns: received (income in that currency, excluding converted-in money), converted out and its share, the rate, `remaining = received − convertedOut` (the period's flow, **not** a balance), and the local spending of the same period.

`foreignEquivalent = localSpending × foreignConverted ÷ localReceived` (integer arithmetic, truncated). It is an **estimate**: spending is not tied to one specific income, and it is only given when a single foreign currency funds that local currency.

## API

`GET /analytics/overview?scope=personal|family&from=YYYY-MM-DD&to=YYYY-MM-DD[&currency=XXX][&accountId=…]`

- Authenticated and household-scoped; the household and member come from the session, never from the request.
- `from`/`to` required, `from ≤ to`, at most 5 years. Anything else is `400`. More than 100 000 rows in the period is `409 RANGE_TOO_LARGE`.
- Response shape: `AnalyticsOverviewDto` in [`shared/src/analytics.ts`](../shared/src/analytics.ts).

## Learning from mappings

See [Categorization](#) in IMPORT_ENGINE/API docs: `GET /categorization/groups` lists similar unresolved transactions (key = first two words after removing the leading city and numbers); `POST /categorization/groups/apply {key, categoryId}` creates or re-points one *tag* rule per keyword and applies it to every similar transaction that was not set by hand. A *tag* is a rule matching its keyword anywhere in the text; the Categories tab lists them per category next to the built-in keywords.

## Not in this step

Period-over-period comparison, merchant drill-down, CSV export, per-member breakdown, net worth/balances, and the "trace" endpoint listing the transactions behind a figure (R7) are **not built yet**. Savings from savings *goals* arrive with Step 4.

## Testing

- Unit: `domain/aggregate.test.ts` — every type, transfers, refunds/reversals, savings, rate, ranking, trend buckets (incl. year boundary), determinism.
- API/isolation: `tests/analytics.test.ts` — exact figures, private vs family vs personal, currencies, categories, validation, other households, anonymous.
- E2E: a new household sees real zeros on the dashboard (`tests/e2e/responsive.spec.ts`).
