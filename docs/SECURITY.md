# FINANSII — Security & Privacy

Principles: privacy by design, least privilege, least data, defense in depth, secure by default. Financial data is treated as highly sensitive even though it is not a GDPR "special category".

## 1. Assets & threats
**Assets:** transaction history, account identifiers (IBANs), credentials/sessions, uploaded statements, household membership, backups.
**Main threats (STRIDE-oriented):** credential stuffing/brute force; session theft (XSS/CSRF); cross-household data access (IDOR/broken authorization); malicious uploads (zip bombs, formula injection, parser exploits, path traversal); sensitive data in logs/backups; SQL injection; dependency compromise; insider/shared-family overreach (privacy between members); lost backup.

## 2. Authentication
- Email + password; **argon2id** (parameters tuned to ≈ 250–500 ms; stored with per-hash salt), minimum length 12, breached/common password check (local list), no composition rules.
- Generic login errors; constant-time comparison; per-account + per-IP rate limit with progressive backoff; audit failed/successful logins.
- Sessions: 256-bit random opaque token; only SHA-256 hash stored; cookie `HttpOnly; Secure; SameSite=Lax; Path=/`; idle timeout (e.g. 30 d, sliding) and absolute timeout (e.g. 90 d) — values configurable; rotate on login and privilege change; revoke on password change; user can list/revoke sessions.
- CSRF: `Origin`/`Host` check + `X-CSRF-Token` (double-submit) on all state-changing requests.
- TOTP 2FA + recovery codes before any non-private exposure (P1). Passkeys considered later.
- Never request/store bank passwords, PINs, OTPs. No bank web scraping.

## 3. Authorization & isolation
- Central policy layer (`can(actor, action, resource)`); roles `OWNER/ADMIN/MEMBER/VIEWER`; per-account `SHARED/PRIVATE`.
- Household id from session only; repositories take it as a mandatory parameter; no unscoped queries (lint/review rule + tests).
- Other-household resources return 404; same-household insufficient permission returns 403.
- Optional PostgreSQL RLS (`app.household_id`) as backstop (decision D-06).
- Automated **isolation test suite**: for each endpoint, user of household B must not read/modify household A (including via IDs inside bodies, e.g. `accountId`, `categoryId` of another household).
- Last-Owner protection; role changes audited.

## 4. Input validation & API hardening
Zod on all inputs (strict objects, max lengths, enum allow-lists); parameterized queries via Prisma only (raw SQL requires review and `Prisma.sql` tagging); `helmet` headers; strict CORS allow-list (same-origin in prod); body-size limits; rate limiting (auth, upload, general); request ID correlation; centralized error handler hides internals; regex in user rules length-limited and executed with a timeout/safe engine (ReDoS) — or restricted to simple operators in v1.
Frontend: React escaping by default, no `dangerouslySetInnerHTML`, strict CSP (no inline scripts), no tokens in JS-accessible storage.

## 5. Secure file handling (imports)
1. Size limit (default 10 MB) enforced at stream level; allowed extensions `.csv`, `.xlsx` only; verify content by **magic bytes** (XLSX = ZIP with `[Content_Types].xml`; CSV = text/encoding sniff), not by client MIME.
2. XLSX: check ZIP entry count/uncompressed size ratio (zip-bomb guard); reject macro-enabled (`.xlsm`, `vbaProject.bin`), external links, and embedded objects; parse with a maintained library in a worker with memory/time limits. Never evaluate formulas — read cached values only.
3. CSV/formula injection: stored text is never interpreted; **on any CSV/XLSX export**, prefix cells beginning with `= + - @ \t \r` with `'`.
4. Store under random server-generated names (UUID) outside the web root, mode 0600, never served directly; original filename stored sanitized as metadata only; no path from user input.
5. Computed SHA-256 for file-level duplicate warning.
6. Antivirus scanning (ClamAV) optional before any multi-user exposure.
7. Retention: uncommitted uploads purged after 24 h; committed originals retained per setting (default: keep, encrypted at rest through disk/volume encryption).

## 6. Encryption
- **In transit:** TLS 1.2+ everywhere externally (Caddy/Let's Encrypt); DB not exposed publicly; backend↔DB on private Docker network.
- **At rest:** full-disk/volume encryption on the host (required); **application-level AES-256-GCM** for `ibanEnc`, TOTP secrets and future OAuth tokens, key from `FIELD_ENCRYPTION_KEY` (versioned key id prefix to allow rotation); IBAN lookup via HMAC-SHA256 blind index. Passwords are hashed, never encrypted.
- Transaction descriptions are *not* field-encrypted (needed for search/categorization); protected by disk encryption, access control and backup encryption. Revisit for SaaS.
- Secrets only in env/Docker secrets; `.env` ignored by Git; `.env.example` contains no real values; secret scanning (gitleaks) in CI and pre-commit.

## 7. Logging, audit, monitoring
- Structured logs (pino) with redaction. **Never log:** amounts, descriptions, counterparties, IBANs, file contents, cookies, tokens, passwords, request bodies of finance endpoints. Log IDs, status codes, durations, request IDs.
- **AuditLog** (append-only, app DB role has no UPDATE/DELETE): login/logout/failed login, password change, session revoke, membership/role changes, account create/delete, import commit/cancel, export, data deletion, settings changes. Metadata contains IDs and counts only.
- Alerts (later): repeated auth failures, unusual export volume.

## 8. Backups & recovery
- Nightly `pg_dump -Fc` plus uploads volume → encrypt (age or GPG) → store off-host (second location). Keep 7 daily / 4 weekly / 12 monthly.
- Backup encryption keys stored separately from backups.
- **Restore drill** monthly to a scratch environment; record result in IMPLEMENTATION_STATUS. A backup never restored is not a backup.
- RPO ≤ 24 h, RTO ≤ 4 h for private use.
- DB role separation: migration role (DDL) vs app role (DML only, no DDL, no UPDATE/DELETE on `AuditLog`).

## 9. Supply chain
Lockfile committed; `npm audit`/Dependabot; minimal dependencies; pin Docker image tags (digest for production); non-root containers; read-only filesystem where possible; SBOM optional.

## 10. Privacy & data protection (North Macedonia)
> This section is engineering guidance, **not legal advice**. Verify with qualified local counsel before onboarding anyone outside the owner's household.

- North Macedonia's **Law on Personal Data Protection** (adopted 2020, in force from Feb 2021 after a transition period) is modelled on the GDPR; the supervisory authority is the national Personal Data Protection Agency (formerly the Directorate). *To verify: current text, official gazette reference, and any 2023+ amendments.*
- Purely personal/household processing is generally outside the controller-obligation regime under GDPR-style laws (household exemption). **This likely applies while FINANSII is used privately by one family**, but data about other individuals (e.g. counterparties' names in statements) is incidental. *To verify with counsel.*
- A **SaaS offering changes this**: FINANSII's operator becomes a controller/processor → lawful basis & consent records, privacy notice (Macedonian), DPA/processor terms, data-subject rights tooling (access/export, rectification, erasure, restriction), records of processing, breach notification (72 h to the Agency), possible DPO/DPIA assessment (large-scale financial data), data-localization/transfer rules if hosting outside MK/EU/EEA, and Agency registration/notification obligations if applicable.
- Privacy-by-design measures already planned: data minimization (store only what features need), purpose-bound fields, export (`POST /data/export`) and erasure (`DELETE /data`) endpoints, retention settings, pseudonymous IDs in logs, encryption, role-based access, audit trail, demo/real separation.
- Intra-household privacy: `PRIVATE` account visibility prevents family members from seeing each other's transactions unless shared.
- Hosting: prefer EU/EEA (or MK) region; document sub-processors if any.

## 11. Open Banking evaluation
**Status: NOT VERIFIED.** On 2026-12-29 the Phase 0 environment could not resolve `developer.nlbgroup.com` (DNS failure), so the NLB Developer Portal could not be read. No claims about its APIs, scopes, sandbox or onboarding are made here. Do not treat anything below as confirmed.

**Research checklist (to be done by a human with browser access, then recorded here):**
| Topic | Question |
|---|---|
| Scope | Is NLB Banka AD Skopje (North Macedonia) covered, or only NLB d.d. (Slovenia) / other group banks? |
| API | Account Information (AIS): accounts list, balances, transactions, history depth, pagination, pending vs booked, transaction identifiers |
| Standard | Berlin Group NextGenPSD2 / STET / proprietary? Version? |
| Auth | OAuth 2.0 flavor (authorization code + PKCE?), SCA redirect/decoupled, consent duration (90 d/180 d?), refresh rules, redirect URI constraints |
| Sandbox | Self-service registration? Test data? Rate limits? Mock TPP certificates allowed? |
| Regulatory | Does a customer-owned personal app need AISP licensing/registration with the National Bank (NBRNM) or an EU NCA? Is there an exemption for accessing one's own data, or must access go through a licensed AISP? |
| Certificates | eIDAS QWAC/QSealC required? Can North Macedonian entities obtain them (North Macedonia is not an EU member; eIDAS cross-recognition?) |
| Production | Onboarding process, fees, timeline, eligibility for individuals, legal-entity requirement |
| Legal | Terms of use, data-processing terms, permitted purposes, data retention limits |

**Assumptions to guard against:** North Macedonia is not an EU member, so PSD2 does not apply directly; availability of PSD2-style APIs for MK retail accounts may differ from Slovenia. Local payment-services legislation and NBRNM requirements must be checked. **Do not assume production access is available.**

**Architecture stance (independent of the findings):** keep Open Banking behind `BankDataProvider`; manual XLSX/CSV import is the primary, always-working path; no scraping; no credential storage; OAuth tokens (if ever) encrypted, consent revocable, consent expiry surfaced in UI, sync is read-only and flows through the same import/dedupe pipeline.
**Go/no-go gate** before Phase 6 implementation: verified legal route for a private user + sandbox access + sustainable maintenance cost. Otherwise remain on manual import.

## 12. Security testing & checklist per feature
Authn/authz tests; household isolation test; input-validation negative tests; upload abuse tests (oversize, wrong magic bytes, zip bomb fixture, path-like filenames, formula cells); log-redaction test; dependency audit in CI; manual review of threat surface for each new endpoint.

## 13. Phase 1 implementation status and security decisions

What is **implemented and covered by automated tests** (`backend/tests`, `backend/src/**/*.test.ts`, `tests/e2e`):

| Area | Implementation |
|---|---|
| Password storage | argon2id (19 MiB, t=2, p=1), per-hash salt; minimum 12 / maximum 128 chars; small deny-list, no single-repeated-character, not equal to the email. Unknown accounts still pay one hash verification (timing equalization); one generic login failure message. |
| Sessions | 256-bit random opaque token; only its SHA-256 is stored. Cookie `HttpOnly`, `SameSite=Lax`, `Path=/`, `Secure` + `__Host-` prefix when `COOKIE_SECURE`/production. Idle timeout 30 d (sliding), absolute 90 d, both configurable. Sessions rotate on login; password change revokes all other sessions; users can list and revoke their own sessions. **No token or user data is ever written to localStorage/sessionStorage** (the only stored value is the UI theme preference; an E2E test asserts this). |
| CSRF | Per-session HMAC token (derived from `SESSION_SECRET` + session id) returned in JSON, kept in JS memory only, required in `X-CSRF-Token` on every authenticated state-changing request; `Origin` allow-list (`CORS_ORIGINS`) checked whenever the browser sends one (also protects login against cross-site forms). No CORS headers are emitted — the app is same-origin by design. |
| Rate limiting | `express-rate-limit`, in-memory: per-IP on register/login, per-account on *failed* logins, per-IP overall. Client IP honors `TRUST_PROXY` hops only. **Limitation:** counters are per process and reset on restart; move to a shared store before running several instances. |
| Authorization | Pure policy module (`policy.ts`) with unit tests for the full role matrix; `PRIVATE` accounts visible to their owner only. |
| Tenant isolation | Household id derives from the session and is re-checked against membership on every request (removed members lose access immediately). Repositories require `householdId`. Other-household resources answer `404`. DB-level: composite FK prevents an account owner from another household. Isolation suite covers lists, get/patch/delete, members, invitations, client-supplied household ids, active-household switching, multi-household users. A mutation test confirmed the suite fails if scoping is removed. |
| Input validation | Strict Zod schemas at every boundary (unknown keys rejected, lengths bounded, money as decimal strings with currency-aware precision), 100 kB JSON body limit, UUID-validated path params, central RFC 7807 error handler that never leaks internals (500s return a generic body + request id). |
| Invitations | Token is shown once, only its SHA-256 is stored, bound to the invited email, single use, 7-day expiry, revocable; `OWNER` can never be granted via invitation (API and DB CHECK). Admins cannot invite or manage other admins. |
| Headers | `helmet` defaults on the API; `Cache-Control: no-store` on all API responses; Caddy adds a strict CSP (scripts `'self'` only — the theme bootstrap was moved to an external file for this reason), `X-Frame-Options: DENY`, `nosniff`, referrer and permissions policies. |
| Logging & audit | `pino` with redaction of cookies, auth headers, passwords, tokens and money fields; request logs contain only id, method, path (no query) and status. `AuditLog` records register/login/logout/failed login/password change/session revoke/household and member/account events with IDs only (verified: no emails, names or amounts), IPs stored as keyed hashes; a database trigger rejects UPDATE/DELETE. |
| Config | Zod-validated at boot; the process refuses to start on invalid values, placeholder `SESSION_SECRET` in production, and never echoes secret values in errors. Compose requires `SESSION_SECRET` and `POSTGRES_PASSWORD` (no defaults). |
| Containers | Multi-stage images; backend runtime runs as the non-root `node` user with production dependencies only; PostgreSQL and the API are not published beyond loopback / the internal network. |

**Known gaps (tracked, not hidden):**
1. No email verification or password reset (no mail transport yet). Registration is therefore closed by default (`invite` mode); `open` mode is for local development only.
2. No 2FA (TOTP) yet — required before any exposure beyond localhost/VPN (backlog X-1).
3. No breached-password (k-anonymity) check; only a tiny local deny-list.
4. Rate-limit state is in memory (see above).
5. Account lockout is throttling only (no permanent lock), by design, to avoid lock-out denial of service.
6. First-user registration in `invite` mode has a theoretical race (two simultaneous first registrations); irrelevant for a private single-owner install, to be fixed with a DB-level guard before SaaS.
7. Audit immutability is enforced by a trigger, not by role separation: the application role still owns the table. Separate migration and application DB roles are planned (backlog).
8. `npm audit` reports advisories in the dependency tree (see IMPLEMENTATION_STATUS); no CI pipeline exists yet to gate them.
9. The development `.env` contains throwaway local-only values; real deployments must generate secrets (`openssl rand -base64 48`).
