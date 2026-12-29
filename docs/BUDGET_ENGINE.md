# FINANSII — Smart Budget Engine

Deterministic, explainable, testable. Pure TypeScript in `backend/src/modules/budgets/domain/`; no randomness, no AI dependency. All amounts are `bigint` minor units in the household base currency (other currencies converted using stored rates, basis recorded).

## 1. Principles
1. **Never allocate more than is available** — hard invariant, enforced in the engine, the service, and tests.
2. **Never double-count savings** — a unit of money is planned once and measured once (see §6).
3. **Transparent** — every allocation carries a `rationale` (inputs, formula, history window, rule applied).
4. **Human in control** — generated budgets are drafts; manual edits are first-class and preserved on regeneration.
5. **Reproducible** — `inputsSnapshot` + `engineVersion` stored with each budget; same snapshot ⇒ same result.

## 2. Inputs (snapshot)
| Input | Source | Notes |
|---|---|---|
| Expected income `I` | Median of completed monthly income over last *N* months (default 6, min 3 else manual input required) for the scope; manual override allowed | Transfers/refunds excluded; one-off income flagged and excluded unless user includes it |
| Fixed obligations `F` | Active `RecurringPayment` with `isFixedObligation` due in the month + categories with `budgetClass=FIXED` (rent, loan installments, insurance, utilities min) | Takes the larger of scheduled vs. historical median per category, never both (avoids double counting) |
| Upcoming one-off payments `U` | Recurring/manual payments due in the month that are not monthly cadence (annual insurance, tax) | Amortization option: spread yearly items over 12 months (setting) |
| Variable spending baseline `V[c]` | Median net spending (refunds netted) per `VARIABLE`/`DISCRETIONARY` category over last *N* months | Trimmed (drop top 1 outlier if N ≥ 6) |
| Household requirements | Per-category **floors** (essentials like groceries/transport/health) and per-member minimums, set by user; default floor = P50 of history for `VARIABLE` essentials | |
| Savings goals | Active `SavingsGoal`s with remaining amount and target date; priority order (user-ordered, then earliest date) | |
| Emergency reserve | System savings goal; target = *k* months of essential spending (default k = 3); monthly contribution rate default 5% of `I` until target met | |
| Buffer | Unallocated cushion, default 5% of `I` | |

If history is insufficient (< 3 months), the engine degrades: uses manual inputs where provided and marks affected allocations `confidence: LOW` with an explanatory message — it does not invent numbers.

## 3. Allocation algorithm (waterfall, deterministic)
```
available      = I − F − U                    (commitments are fixed first)
if available ≤ 0 → status DEFICIT; allocate nothing discretionary; report shortfall; stop.

Tier 1  essentials        : target = V[c] for essential categories, floor = user/P50 floor
Tier 2  emergency reserve : target = min(remaining reserve gap, reserveRate × I)
Tier 3  goals             : target_g = ceil(remaining_g / monthsLeft_g) in priority order
Tier 4  discretionary     : target = V[c] (planned scale factor 1.0)
Tier 5  buffer            : bufferRate × I
```
1. Compute each tier's total target. Allocate tiers in order while funds remain.
2. If total targets exceed `available`, **reduce from the lowest tier upward**: buffer → discretionary (down to 50% of baseline, then to 0) → goals (flag `UNDERFUNDED`, push date estimate) → reserve → essentials (never below floor; if floors alone exceed available ⇒ `DEFICIT`).
3. Within a tier, proportional scaling with **largest-remainder rounding** so allocations sum exactly to the tier's funded amount (ties broken by category id).
4. Remaining funds (after all targets met) → `UNALLOCATED` line (user decides). The engine never silently pushes extra money into any line.
5. Post-condition assert: `Σ plannedMinor ≤ available`, all `plannedMinor ≥ 0`, limits ≥ planned when set.

## 4. Manual changes, limits, scenarios
- Editing an allocation sets `isManual=true`. Regeneration treats manual lines as fixed and redistributes only the non-manual remainder.
- Increasing a line beyond what remains is rejected (`422`) with the maximum possible amount; the user must decrease another line or raise income.
- **Spending limit** (`limitMinor`) is a ceiling for alerts and may differ from `plannedMinor`; limit ≥ planned.
- **Scenarios**: a scenario is a Budget row with `isScenario=true` and `baseBudgetId`, produced by changing inputs (income ±%, remove/add obligation, change goal date, different reserve rate). Scenarios are side-by-side comparable and never modify the ACTIVE budget; "promote" copies a scenario into the active budget.
- Scope: `FAMILY` and `PERSONAL` budgets are independent. A member's contribution to the family is a transfer and is excluded from the personal budget's expenses (no double counting between scopes).

## 5. Planned vs actual
For month `m`, per allocation:
- Category: `actual = Σ COMPLETED net expense` (expenses minus linked refunds; transfers/reversed excluded) booked in `m`; `pending` shown separately as *committed*; `variance = planned − actual`; `usedPct = actual / planned`.
- Goal/reserve: `actual = Σ GoalContribution` dated in `m`.
- Projection (deterministic): `projected = actual × daysInMonth / daysElapsed` shown for variable categories only after day 5; alerts at 80% and 100% of limit.
- Every figure is traceable to its transaction IDs.

## 6. Avoiding double-counting savings
- Savings are planned **only** via `GOAL`/`RESERVE` allocations. Categories of kind `SAVINGS` are excluded from category allocations.
- Moving money to a savings account/goal is a `TRANSFER` (not an expense). A transfer linked to a goal creates exactly one `GoalContribution` (unique on `transactionId`). Without linking, the transfer is an unplanned internal movement and does not appear as spending or as a contribution.
- Goal progress = Σ contributions; never also counted as "income left over".
- Unspent money flowing back into `UNALLOCATED` is not auto-converted into a goal contribution.
- Emergency reserve is modeled as a system savings goal so it follows identical rules.

## 7. Invariants (property-tested with fast-check)
1. `Σ allocations ≤ available` for any inputs.
2. `Σ tier allocation = funded amount of tier` (exact; no lost/extra minor units).
3. No negative allocations; floors respected unless `DEFICIT`.
4. Monotonic: increasing income never decreases any allocation.
5. Idempotent: regenerating with unchanged inputs and manual lines yields an identical budget.
6. A transaction contributes to at most one budget line's actuals.
7. Transfers never affect category actuals.

## 8. Recommendations & insights hooks
The engine exposes structured findings (e.g. `FIXED_RATIO_HIGH` when `F/I > 0.5`, `NO_RESERVE`, `GOAL_UNDERFUNDED`, `CATEGORY_OVERSPEND_TREND`). The Insights module renders them with the evidence shown. Thresholds are constants in one file, documented, and configurable.

## 9. Testing
Table-driven unit tests for each tier and reduction path; deficit; insufficient history; multi-currency conversion basis; rounding with awkward remainders (1–3 minor units); manual lines; scenario clone/promote; planned-vs-actual with refunds, reversals, pending and transfers; plus the property tests above.
