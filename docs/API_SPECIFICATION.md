# FINANSII — REST API Specification

Base path `/api/v1`. JSON. Request schemas live as Zod schemas in `shared/src` (the single source of truth, used by both API and UI); this document describes behavior and is updated as endpoints are implemented.

## 0. Implementation status (Phase 1)

**Implemented and tested:** `GET /health`, `GET /ready`; `POST /auth/register|login|logout|password|active-household`, `GET /auth/me`, `GET /auth/sessions`, `DELETE /auth/sessions/:id`; `POST /households`, `GET|PATCH /households/current`; `GET /members`, `PATCH|DELETE /members/:id`, `GET|POST /members/invitations`, `DELETE /members/invitations/:id`; `GET /banks`; `GET|POST /accounts`, `GET|PATCH|DELETE /accounts/:id`.

**Additions to the Phase 0 draft:** `POST /members/invitations/accept` (an existing user accepts an invitation for their email); `GET /members/invitations` and `DELETE /members/invitations/:id` (list/revoke). `POST /auth/register` accepts an optional `inviteToken`. List endpoints return `{ "data": [...] }` without cursors for now (lists are small; cursor pagination arrives with transactions).

**Behavior notes:**
- Household-scoped endpoints with no active household respond `409 NO_ACTIVE_HOUSEHOLD`.
- `DELETE /accounts/:id` is a soft delete; `PATCH` can archive/restore (`isArchived`). `GET /accounts?includeArchived=true` lists archived ones.
- `PRIVATE` accounts are invisible (404) to every member except their owner — including owners and admins of the household.
- Registration: `REGISTRATION_MODE=invite` (default) allows only the first user or invitation holders; `open` is for local development.
- Request bodies are strict: unknown fields (e.g. `householdId`, `role`, `isActive`) are rejected with `400`.
- Rate limits: 30 register/login requests per IP per 15 min; 5 failed logins per account (email) per 15 min; 600 requests per IP per minute overall (all configurable). In-memory, per process.

**Not implemented yet:** `/auth/2fa/*`, `/accounts/:id/balance`, everything under Transactions, Import Center, Categories, Analytics, Budgets, Goals, Recurring, Insights, Settings/Data, Audit, Open Banking, `Idempotency-Key`.

**Phase 2 / Step 1 additions (implemented and tested):**

| Method | Path | Notes |
|---|---|---|
| GET | `/transactions` | Offset pagination: `page`, `pageSize` (≤ 200) → `{ data, page, pageSize, total }`. Filters: `accountId, from, to, type, status, currency, q, minAmount, maxAmount`; sort: `sort=date\|amount`, `dir=asc\|desc`. Transactions of PRIVATE accounts are visible to their owner only |
| POST | `/transactions` | Manual entry (signed decimal string; type derived from the sign unless given; amount precision checked against the currency) |
| GET / PATCH / DELETE | `/transactions/:id` | PATCH: description, notes, type, status only — never amount, date or original text. DELETE is a soft delete |
| GET | `/imports/formats` | Available parsers, with `validated` (NLB is listed as **not** validated) |
| POST | `/imports?accountId&filename[&sheet&headerRow]` | **Raw body upload** (`application/octet-stream`) instead of multipart (deviation from the Phase 0 draft: no extra dependency, size limit enforced while streaming). Returns the preview batch (201) |
| GET | `/imports`, `/imports/:id`, `/imports/:id/rows` | History, batch summary, rows (`decision` filter, pagination) |
| PATCH | `/imports/:id/mapping` | Set/replace the column mapping (re-parses stored cells) |
| PATCH | `/imports/:id/rows/:rowId` | Resolve a review row: `IMPORT_AS_NEW`, `SKIP`, `UPDATE_EXISTING` (pending completion only) |
| POST | `/imports/:id/commit` | `{ confirmReimport? }`; idempotent; `409 REVIEW_REQUIRED`, `FILE_ALREADY_IMPORTED`, `MAPPING_REQUIRED`, `ACCOUNT_INACTIVE` |
| DELETE | `/imports/:id` | Cancel an unconfirmed import (204) |

Error codes added: `UNSUPPORTED_FILE_TYPE` (415), `CONTENT_MISMATCH` (415), `UNSUPPORTED_CONTENT_TYPE` (415), `FILE_EMPTY` (400), `FILE_TOO_LARGE` (413), `TOO_MANY_ROWS`, `NO_DATA`, `HEADER_NOT_FOUND`, `SHEET_NOT_FOUND`, `UNREADABLE_FILE`, `UNSAFE_WORKBOOK`, `CSV_PARSE_ERROR` (422), `ACCOUNT_INACTIVE`, `ROW_NOT_REVIEWABLE`, `IMPORT_NOT_EDITABLE`, `IMPORT_NOT_CANCELLABLE`, `IMPORT_NOT_COMMITTABLE` (409). Uploads have their own rate limit (default 60 per 15 min per IP).

## 1. Conventions
- **Auth:** session cookie (`HttpOnly; SameSite=Lax`, plus `Secure` and the `__Host-` prefix over HTTPS). Mutating requests require `X-CSRF-Token` (returned by `/auth/login`, `/auth/register`, `/auth/me`) and, when the browser sends one, an allowed `Origin`.
- **Tenancy:** active household derived from the session; endpoints are household-scoped implicitly (`/transactions`, not `/households/:id/transactions`). Resources in another household → `404`.
- **Money:** `{ "amount": "-1250.50", "currency": "MKD" }` — a decimal **string** (never a JSON number), with at most the currency's minor-unit digits (2 for MKD/EUR). *(Revised in Phase 1 from the Phase 0 draft `amountMinor`; see ARCHITECTURE decision D-01.)* Dates: `YYYY-MM-DD` for calendar dates; ISO-8601 UTC for timestamps.
- **IDs:** UUID strings.
- **Pagination:** cursor-based `?limit=50&cursor=…` → `{ "data": [...], "nextCursor": "…" | null }`. Max limit 200.
- **Filtering/sort:** explicit allow-listed query params, validated.
- **Errors:** RFC 7807 `application/problem+json`: `{ type, title, status, detail, code, errors?: [{ path, message }], requestId }`. No stack traces or financial values in errors.
- **Idempotency:** `POST /imports/:id/commit` is idempotent by batch id; other create endpoints accept optional `Idempotency-Key`.
- **Rate limits:** strict on `/auth/*` and `/imports` uploads; general per-user limit elsewhere; `429` + `Retry-After`.
- **Versioning:** URL major version; additive changes only within `v1`.
- **Scope parameter** on analytics: `scope=family|personal` (personal = the requesting member's accounts).

## 2. Endpoints
Legend: roles — **O**wner, **A**dmin, **M**ember, **V**iewer. "own" = own accounts only.

### Meta
| Method | Path | Notes |
|---|---|---|
| GET | `/health` | Liveness (no auth, no DB detail) |
| GET | `/ready` | Readiness incl. DB check |

### Auth & session
| Method | Path | Notes |
|---|---|---|
| POST | `/auth/register` | Only first user / invite-token (private mode) |
| POST | `/auth/login` | Rate-limited, generic failure message |
| POST | `/auth/logout` | |
| GET | `/auth/me` | User, memberships, active household |
| POST | `/auth/password` | Change password (revokes other sessions) |
| GET/DELETE | `/auth/sessions`, `/auth/sessions/:id` | List / revoke |
| POST | `/auth/2fa/*` | Planned (TOTP) |
| POST | `/auth/active-household` | Switch household |

### Households & members
| Method | Path | Roles |
|---|---|---|
| POST | `/households` | any user |
| GET/PATCH | `/households/current` | all / O,A |
| GET | `/members` | all |
| POST | `/members/invitations` | O,A |
| PATCH/DELETE | `/members/:id` | O,A (role changes audited; last Owner protected) |

### Banks & accounts
| Method | Path | Roles |
|---|---|---|
| GET | `/banks` | all |
| GET/POST | `/accounts` | all (visibility-filtered) / O,A,M(own) |
| GET/PATCH/DELETE | `/accounts/:id` | per ownership/role |
| GET | `/accounts/:id/balance` | computed + reconciliation status |

### Transactions
| Method | Path | Notes |
|---|---|---|
| GET | `/transactions` | Filters: `from,to,accountId,memberId,categoryId,merchantId,type,status,minAmount,maxAmount,q,needsReview,scope` |
| POST | `/transactions` | Manual entry |
| GET/PATCH/DELETE | `/transactions/:id` | Soft delete |
| POST | `/transactions/:id/category` | Manual correction; optional `createRule: true` |
| POST | `/transactions/transfers` | Link two transactions as a transfer |
| DELETE | `/transactions/transfers/:groupId` | Unlink |
| POST | `/transactions/:id/link-refund`, `/transactions/:id/reverse` | |
| GET | `/transactions/review` | Review queue (uncategorized/low confidence/unlinked refund) |

### Import Center
| Method | Path | Notes |
|---|---|---|
| POST | `/imports` | `multipart/form-data` (file + `accountId`); validates, detects format, creates batch + preview |
| GET | `/imports` | History |
| GET | `/imports/:id` | Batch summary |
| GET | `/imports/:id/rows` | Rows with decision, errors; filter by decision |
| PATCH | `/imports/:id/rows/:rowId` | Manual review decision (import as new / mark duplicate of X / skip) |
| POST | `/imports/:id/commit` | Idempotent |
| DELETE | `/imports/:id` | Cancel uncommitted batch |
| GET | `/imports/:id/errors.csv` | Error report |
| GET | `/imports/formats` | Supported parsers |

### Categories, merchants, rules
`GET/POST /categories`, `PATCH/DELETE /categories/:id` · `GET/POST /merchants`, `PATCH/DELETE /merchants/:id`, `POST /merchants/:id/aliases` · `GET/POST /rules`, `PATCH/DELETE /rules/:id`, `POST /rules/preview` (dry-run: which transactions would match), `POST /rules/apply` (re-run, never overrides manual).

### Analytics
**Implemented:** `GET|POST /foreign-income/sources`, `PATCH|DELETE /foreign-income/sources/:id`, `PUT|DELETE /foreign-income/sources/:id/months/:YYYY-MM`, `POST /foreign-income/conversions`, `DELETE /foreign-income/conversions/:transactionId` (declared monthly foreign income; see [ANALYTICS.md](ANALYTICS.md)); `GET /analytics/foreign-income?scope&from&to` (conversions of foreign income, see [ANALYTICS.md](ANALYTICS.md)); `GET /categorization/groups`, `POST /categorization/groups/apply {key, categoryId}` (map similar transactions at once and learn a tag), `POST /rules/:id/apply`; `GET /analytics/overview?scope=personal|family&from&to[&currency][&accountId]` — summary, categories, merchants and trend in one response; definitions and privacy rules in [ANALYTICS.md](ANALYTICS.md). The rows below are the still-planned endpoints.

| Method | Path |
|---|---|
| GET | `/analytics/summary?period=month\|year&date=…&scope=` |
| GET | `/analytics/categories`, `/analytics/merchants` |
| GET | `/analytics/trends?granularity=month&from&to` |
| GET | `/analytics/comparison?scope=personal,family` |
| GET | `/analytics/net-worth` |
| GET | `/analytics/trace?…` (IDs/rule versions behind a figure) |
| GET | `/reports/export` | CSV |

### Budgets
`GET /budgets?month=` · `POST /budgets/generate` (returns draft + rationale, not persisted until saved) · `POST /budgets` · `PATCH /budgets/:id` · `PATCH /budgets/:id/allocations/:aid` · `POST /budgets/:id/scenarios` · `GET /budgets/:id/actuals` (planned vs actual) · `POST /budgets/:id/activate`.

### Savings goals
`GET/POST /goals` · `GET/PATCH/DELETE /goals/:id` · `POST /goals/:id/contributions` · `GET /goals/:id/projection`.

### Recurring & insights
`GET /recurring`, `POST /recurring`, `POST /recurring/detect` · `GET /insights` (each with `evidence` & `formula`) · `POST /insights/:id/dismiss`.

### Settings & data
`GET/PATCH /settings` · `GET /exchange-rates`, `POST /exchange-rates` · `POST /data/export` (full household export) · `DELETE /data` (household erasure, confirmed) · `POST /demo-data` / `DELETE /demo-data`.

### Audit
`GET /audit-logs` (O,A) — household-scoped, paginated.

### Open Banking (Phase 6, behind feature flag)
`GET /open-banking/providers` · `POST /open-banking/consents` · `GET /open-banking/callback` · `POST /open-banking/sync/:accountId` · `DELETE /open-banking/consents/:id`.

## 3. Status/error codes
`400` validation · `401` unauthenticated · `403` forbidden (same household, insufficient role) · `404` not found / other household · `409` conflict (duplicate, version) · `413` file too large · `415` unsupported file type · `422` semantic failure (e.g. unparseable statement) · `429` rate limited · `500` unexpected (generic body, request id).
