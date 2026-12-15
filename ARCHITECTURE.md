# Architecture

Living document of how the system is built and why. Update it whenever a significant decision is made.

## System overview

```
Browser (React SPA)
   │  same origin: /api/v1/*, /health, /ready
   ▼
Vite dev proxy (dev)  /  reverse proxy (prod)
   │
   ▼
NestJS API ──► MySQL 8 (TypeORM, migrations)
   │
   └─► Monitoring scheduler (Phase 4) ──► HTTP health checks to registered services
```

## Decisions

### ADR-001: Monorepo with independent apps
`frontend/` and `backend/` live in one Git repository but each has its own `package.json`, lockfile, scripts, `.env` and tests. Either can be built, tested and deployed alone. One repo keeps API changes and UI changes in the same pull request.

### ADR-002: Same-origin API access via proxy
The SPA calls relative URLs (`/api/v1/...`). In development Vite proxies them to the backend; in production a reverse proxy (Nginx or the hosting platform) does the same. This lets authentication use **HttpOnly, Secure, SameSite cookies** (Phase 2) instead of tokens in `localStorage`, which XSS could steal. CORS is still configured from `CORS_ORIGINS` for any other legitimate clients.

### ADR-003: Validated environment configuration
`backend/src/config/env.validation.ts` declares every variable with class-validator rules. The app refuses to start with a missing or invalid value, and the error message lists only variable names, never values.

### ADR-004: Migrations only, no `synchronize`
`synchronize: false` everywhere. The Nest app and the TypeORM CLI share one options builder (`src/database/typeorm.options.ts`), so migrations run against exactly the settings the app uses. The CLI runs on compiled JavaScript (`dist/`) because the project is ESM. Timestamps are stored in UTC (`timezone: 'Z'`).

### ADR-005: API layout
- Business endpoints are versioned under `/api/v1`.
- `/health` (liveness: process up, no DB) and `/ready` (readiness: runs `SELECT 1`, 503 if MySQL is down) sit at the root for load balancers and orchestrators.
- Swagger UI is served at `/docs`.
- A global `ValidationPipe` with `whitelist` and `forbidNonWhitelisted` rejects unknown fields.

### ADR-006: Logging
JSON logs to stdout through Nest's `ConsoleLogger({ json: true })`, with `redact` masking keys such as `password`, `token` and `authorization`. Secrets are never interpolated into message strings.

### ADR-007: Dependencies kept minimal
The NestJS 12 scaffold included `@nestjs/observe` (a hosted telemetry SaaS) and `@nestjs/mau` (a deploy platform). Both were removed: they aren't needed, and Observe would send telemetry to a third party.

## Backend module map (planned)

| Module | Responsibility | Phase |
|---|---|---|
| HealthModule | Liveness / readiness probes | 1 ✅ |
| AuthModule, UsersModule, AuditLogsModule (base) | Registration, login, JWT cookies, refresh rotation, RBAC, user admin | 2 ✅ |
| ServicesModule, UrlSafetyModule | Monitored service CRUD, search, filters, stats, soft delete, SSRF-safe URL validation | 3 ✅ |
| MonitoringModule, HealthChecksModule | Scheduled checks, DB leases, thresholds, history, summary and series, retention | 4 ✅ |
| IncidentsModule, AlertsModule, AuditLogsModule | Detection, deduplication, lifecycle, notes, timeline, acknowledgement | 5 ✅ |
| AnalyticsModule, ReportsModule | Aggregations, dashboard, reports, CSV export | 6 ✅ |


## Data model (Phase 2)

Eight tables: the seven required ones plus `refresh_tokens`, which secure login sessions need (rotation and revocation).

```
users ─┬─< refresh_tokens            (user_id, CASCADE: tokens die with the user)
       ├─< services.created_by_id    (SET NULL)
       ├─< incident_notes.author_id  (SET NULL)
       ├─< incidents.resolved_by_id  (SET NULL)
       ├─< alerts.acknowledged_by_id (SET NULL)
       └─< audit_logs.actor_id       (SET NULL; NULL actor = the system)

services ─┬─< health_checks  (service_id, CASCADE)
          └─< incidents      (service_id, RESTRICT)
                 ├── alerts          (incident_id UNIQUE → one alert per incident, RESTRICT)
                 └─< incident_notes  (incident_id, RESTRICT)

audit_logs → any row through (entity_type, entity_id), e.g. ('INCIDENT', 42)
```

| Table | Purpose | Key rules |
|---|---|---|
| `users` | People who sign in | `email` UNIQUE; `role` ADMIN or DEVELOPER; `password_hash` (bcrypt) never selected by default; users are deactivated (`is_active`), never deleted, so history keeps its authors |
| `refresh_tokens` | One row per login session | Only a SHA-256 hash of the token is stored; `revoked_at`, `replaced_by_id` support rotation and theft detection |
| `services` | Monitored services | Soft delete (`deleted_at`) keeps incident history; a stored generated column `active_name` = name while not deleted makes `UNIQUE(environment, active_name)` apply only to live services |
| `health_checks` | One row per health-check request | Highest-volume table: index `(service_id, checked_at)` for history and charts, `(checked_at)` for the retention job |
| `incidents` | Failures that need attention | Generated column `active_service_id` = service_id while status ≠ RESOLVED, with UNIQUE, so **MySQL itself rejects a second active incident for the same service**, even under concurrent inserts. `resolution_type` (MANUAL or AUTO_RECOVERY) and `recovered_at` keep automatic recovery separate from manual resolution |
| `alerts` | Notification of an incident | `incident_id` UNIQUE (no duplicate alerts); `status` ACTIVE, ACKNOWLEDGED or RESOLVED with `acknowledged_at` and `acknowledged_by_id` |
| `incident_notes` | Investigation notes | Never deleted when the incident resolves |
| `audit_logs` | Who did what, when | `action`, `entity_type`, `entity_id`, JSON `metadata`; also the source of each incident's timeline |

Why these choices:
- **Foreign keys with explicit actions.** History tables use RESTRICT, so an incident can't lose its service. Users use SET NULL on authored rows, so history survives. MySQL forbids CASCADE or SET NULL on a column that feeds a stored generated column, which is another reason `incidents.service_id` is RESTRICT.
- **Uniqueness in the database, not only in code.** "Check, then insert" in code races when two requests arrive together. A UNIQUE index makes the second insert fail; the service catches `ER_DUP_ENTRY` and answers 409, or reuses the existing row.
- **Integer keys.** Even `health_checks` stays well below the INT limit (100 services checked every 30 s is about 105 million rows a year before retention), and plain integers avoid MySQL BIGINT values coming back as strings.
- **snake_case columns** through a custom TypeORM naming strategy; TypeScript keeps camelCase.
- All times are UTC.

### ADR-008: Authentication design
- **Access token:** a JWT (HS256, 15 min) in an `access_token` cookie: HttpOnly (page scripts can't read it, so XSS can't steal it), `SameSite=Strict` (other sites can't make the browser send it, which blocks CSRF), and `Secure` in production. `Authorization: Bearer` is also accepted, for Postman, Swagger and scripts.
- **Refresh token:** a random opaque value (not a JWT) in a `refresh_token` cookie, scoped to `path=/api/v1/auth`, valid for 7 days, and stored only as a SHA-256 hash. Each refresh **rotates** it: the old one is revoked and replaced. If a revoked token is presented again, it was probably stolen, so **all of that user's sessions are revoked**. A 30-second grace period after a normal rotation stops two browser tabs refreshing at the same moment from logging everyone out.
- **Every request reloads the user** (one primary-key lookup), so deactivation and role changes take effect immediately, not when the token expires. Roles are never trusted from token claims.
- **Login is timing-safe:** an unknown email still runs a bcrypt comparison against a dummy hash, and both failures return the same "Invalid email or password", so nobody can probe which emails are registered.
- **Passwords:** bcrypt cost 12, length 10–72 characters (bcrypt ignores anything after 72 bytes), at least one letter and one digit.
- **Registration** is off unless `ALLOW_REGISTRATION=true`, and it always creates a DEVELOPER. The role field isn't accepted: a request that sends `role` is rejected with 400 by the whitelist validation. Only admins assign roles.
- **Admin safety:** admins can't demote or deactivate themselves, and the last active admin can't be removed. That check runs inside a transaction with row locks. Deactivating a user also revokes their sessions.
- **Rate limits:** 100 requests/min per IP globally; login and registration have a stricter limit (`AUTH_THROTTLE_LIMIT`, default 5/min). Counts are kept in memory, so multiple instances would need Redis (Phase 7).
- `@nestjs/jwt` + `bcrypt` were chosen over the newer `@nestjs/authentication` 0.x package, because the project spec names them and they are mature and widely known.

### ADR-009: SSRF protection for monitored URLs
Admins register URLs that the server itself will request. Without a guard, anyone with admin access could make the backend fetch `http://169.254.169.254/` (cloud credentials), `http://localhost:3306`, or anything else on the internal network.

`UrlSafetyService` (`backend/src/common/url-safety/`) checks a URL in layers:
1. **Syntax:** http or https only, no embedded `user:pass@`, fragment removed. The WHATWG URL parser normalizes tricks like `http://2130706433/` or `http://0x7f.1/` to `127.0.0.1` before any check runs.
2. **Host name rules:** `localhost`, `*.localhost`, `*.local`, `*.internal` and `*.home.arpa` are refused without a lookup.
3. **DNS resolution:** the name is resolved (3 s timeout), and **every** returned address must be public. One private answer among several is enough to refuse, because the client might be routed to it.
4. **Blocked ranges:** loopback, RFC 1918, link-local and metadata, CGNAT, multicast, reserved and documentation ranges, and their IPv6 equivalents (unique-local, link-local, NAT64, 6to4). IPv4-mapped IPv6 addresses are checked against the IPv4 rules. Gotcha: Node's `BlockList` also tests IPv4 addresses against IPv6 rules in their mapped form, so blocking `::ffff:0:0/96` would block **all** of IPv4. That bug was caught by a test.

**Checking at save time is not enough.** DNS can change after the check (DNS rebinding), and a target can redirect to an internal host. Phase 4 therefore re-runs the check before **each** health check, connects only to the vetted IP, and re-validates every redirect hop.

`MONITOR_ALLOW_PRIVATE_TARGETS=true` relaxes rules 2–4 for a local demo only. It defaults to false.

The DNS resolver is injected (`DNS_LOOKUP`), so unit and e2e tests use a fake resolver and never depend on the network.

### ADR-010: Visual design system
Built with the frontend-design guidance: a plan first, reviewed against the brief, then built and critiqued from screenshots.

- **Audience and job:** developers and on-call engineers answering "what is broken right now?", often in a hurry.
- **Principle, "color means state":** the interface is graphite on a cool grey-green paper (`--paper #f2f3f0`, `--ink #1a1d1b`). Saturated color is reserved for health (`--ok`, `--warn`, `--fail`, `--none`), so red on screen always means a real problem. Buttons are ink, not a brand blue.
- **Signature, a status shape system** (`StatusGlyph`): healthy is a filled circle, degraded a diamond, unhealthy a triangle, unknown a hollow ring. It works for colour-blind users and in greyscale. On narrow screens tables show the glyph alone, and the label stays available to screen readers. The only ambient motion is a pulse on unhealthy glyphs, disabled under `prefers-reduced-motion`.
- **Type:** Atkinson Hyperlegible Next (self-hosted through `@fontsource-variable`, no third-party font CDN), designed to keep l/1/I and 0/O distinct, which matters for host names. Minor-third scale from 15 px; tabular numbers; sentence case, no all-caps labels.
- **Layout:** light sidebar with the user menu at the bottom (no top bar); flat, thin-ruled tables instead of card grids; facts as definition lists; destructive actions behind a typed confirmation.
- **Rejected first instinct:** dark sidebar, blue accent, Inter, shadowed cards and uppercase labels, the generic SaaS kit.

### ADR-011: Monitoring engine
**Scheduling with a database lease.** A tick runs every `MONITOR_TICK_SECONDS` (10 s). One atomic statement claims due work:
`UPDATE services SET lease_owner = <instance>, lease_until = now + N … WHERE monitored AND due AND lease free … ORDER BY next_check_at LIMIT <batch>`.
InnoDB row locks make each row go to exactly one claimer, which gives:
- **No overlapping checks**, within a process (each tick also skips while the previous run is still going) and across processes. A test runs two engines on one database at once: every service is checked exactly once.
- **Crash recovery:** a lease expires on its own (the batch time at the configured concurrency, plus a margin), and another instance takes the service over.
- **Horizontal scale:** any number of backend instances can run the scheduler. `MONITOR_ENABLED=false` gives API-only instances.

**Results are written conditionally.** The network call runs *outside* any transaction, so no row lock or connection is held while waiting on a slow server. The result is written in one transaction (insert the `health_checks` row, update the service's status, streaks and `next_check_at`, release the lease) **only if** this instance still holds the lease **and** the URL hasn't changed meanwhile. A result for a URL an admin just edited is discarded rather than shown against the new URL.

**Isolation.** Checks run with a concurrency limit (`MONITOR_CONCURRENCY`). Each check catches its own errors, so one broken service never stops the others, and its lease is released.

**Probe** (`HttpProbe`, Node `http`/`https`, no extra dependency):
- re-runs the SSRF guard **at check time**;
- pins the socket to the vetted IP with a custom `lookup` (defeats DNS rebinding; TLS still validates the real host name);
- follows up to `MONITOR_MAX_REDIRECTS` redirects manually, re-checking every hop;
- closes the socket once headers arrive (never downloads bodies);
- has one deadline for everything.

Response time = until final headers, redirects included.

**Health rules** (`health-rules.ts`, a pure function with exhaustive tests):
- a check is UP (< 400), DEGRADED (slower than `MONITOR_DEGRADED_MS`) or DOWN (≥ 400, or no response);
- failures below `MONITOR_FAILURE_THRESHOLD` make the service DEGRADED; reaching it makes the service UNHEALTHY;
- leaving UNHEALTHY needs `MONITOR_RECOVERY_THRESHOLD` successes in a row (no flapping).

**Time zones.** Every SQL time comparison uses `UTC_TIMESTAMP()` (and, since ADR-013, every session also runs in UTC). Stored DATETIMEs are UTC, while `NOW()` follows the MySQL session zone. On the development machine that zone is IST, so `NOW()` would schedule everything 5½ hours off. Chart buckets use `TIMESTAMPDIFF(SECOND, '1970-01-01', …)`, which is zone-independent (unlike `UNIX_TIMESTAMP`).

**Retention.** Hourly, in batches of 5000: `health_checks` older than `HEALTH_CHECK_RETENTION_DAYS`, plus refresh tokens expired or revoked more than a day ago. Incidents, notes, alerts and audit logs are never deleted.

**Charts** (built with the dataviz guidance): one measure on one axis (average response time of successful checks). Buckets containing failures are shaded with the failure status color, rather than using a second y-axis. A dashed line marks the real "slow" threshold, the tooltip explains every bucket (including failure-only ones), isolated points get a dot, and the check log is the table view. Status colors were validated with the dataviz palette script: the original amber failed deuteranopia separation from red (ΔE 2.5), so marks now use `--warn #b07d00` (ΔE 8.2) and text uses `--warn-text #8a6200` (5.5:1). The list's heartbeat strip encodes results by **height** as well as color.

**Development seed history:** `npm run seed` adds 24 h of *synthetic* checks only for seed services that have no real checks yet. The statuses come from the same health rules. Skip it with `SEED_HISTORY=false`.

### ADR-012: Incident lifecycle
```
            3 failures in a row                 acknowledge / "Start investigating"
 service ─────────────────────▶ OPEN ───────────────────────────────▶ INVESTIGATING
 UNHEALTHY   (+ alert ACTIVE)    │  ▲                                   │
                                 │  └────────── "Move back to open" ────┘
            recovery, untouched  │                                      │ recovery: only recovered_at is set,
            (INCIDENT_AUTO_RESOLVE)                                      │ a person decides; a relapse clears it
                                 ▼                                      ▼
                    RESOLVED (AUTO_RECOVERY)            RESOLVED (MANUAL, with note and resolver)
```
- **Automatic actions run inside the monitor's result transaction** (`IncidentAutomationService.onCheckRecorded` receives the same `EntityManager`). A check result, the incident it opens and the alert are committed together or not at all.
- **Decisions are a pure function** (`decideAutomation`), unit-tested for every combination: open, failure recurred, auto-resolve, record recovery, nothing.
- **No duplicates.** The engine simply inserts. `uq_incidents_active_service` (generated column = service_id while unresolved) rejects a second active incident, and the duplicate-key error is caught. InnoDB rolls back only that statement, so the check result still commits. Tested with 5 concurrent automations: one incident, one alert.
- **Severity by environment:** Production → CRITICAL, Staging → MEDIUM, Development → LOW. Anyone can re-triage.
- **Automatic recovery is kept separate from resolution.** `recovered_at` records when monitoring saw the service healthy again. `resolution_type` is AUTO_RECOVERY or MANUAL, and `resolved_by_id` is set only for people. Untouched (OPEN) incidents auto-resolve. If someone is investigating, the engine never closes the incident for them.
- **Resolved is final.** A service still failing after a manual resolution gets a new incident on its next check, so history stays truthful.
- **Acknowledge** is a conditional `UPDATE … WHERE status = 'ACTIVE'`. With two simultaneous clicks, one wins and the other gets 409 naming who acknowledged first. It also moves an OPEN incident to INVESTIGATING.
- **Permissions:** developers and admins can both triage, acknowledge, resolve and add notes (spec: "developers investigate incidents… perform permitted incident actions"). Service management stays admin-only.
- **Timeline:** every incident, alert and note event is written to `audit_logs` with `entity_type = 'INCIDENT'`. One indexed query `(entity_type, entity_id, created_at)` plus the notes table gives the full story with actors (`actor_id NULL` = the system).
- **Navigation badges:** active incidents and unacknowledged alerts, refreshed every 30 s and immediately after any action.

### ADR-013: Every database session runs in UTC
Found during the Phase 5 browser review: a new incident showed "opened in 5 hours". Columns filled by MySQL itself (`created_at DEFAULT CURRENT_TIMESTAMP(6)`, `updated_at ON UPDATE CURRENT_TIMESTAMP`, soft-delete `deleted_at`) are computed in the **session** time zone. The development server runs in IST, while the app reads DATETIMEs as UTC (`timezone: 'Z'`), so those values were 5½ hours in the future. Values the app writes itself (`checked_at`, `last_login_at`, leases) were already correct.

Fix: `utcMysqlDriver` (passed as TypeORM's `driver` option) runs `SET time_zone = '+00:00'` on every pooled connection the moment it is created, before any query. The app is now correct whatever the server's zone is, without changing global MySQL settings that other applications share. Regression tests assert the session zone is UTC and that DB-defaulted timestamps equal "now".

Rows created before this fix keep their shifted values. On a development machine, reseed (see the README).

### ADR-014: Analytics, reports and CSV
- **Only live aggregation:** every dashboard and report figure is a SQL aggregate over `services`, `health_checks`, `incidents` and `alerts`. Nothing is hardcoded, cached or pre-computed, and deleted services are excluded. The e2e tests check every number against hand-computed fixtures.
- **Definitions:**
  - **uptime** = (up + slow) / all checks;
  - **average response** = successful checks only (a 503 in 30 ms isn't "fast");
  - **MTTA** = alert acknowledged − incident opened;
  - **MTTR** = resolved − opened, over incidents resolved or acknowledged within the window;
  - **p95** = smallest value with `CUME_DIST() ≥ 0.95` per service (MySQL 8 window function).
- **The reader's calendar, UTC storage:** the dashboard sends `tzOffsetMinutes` (from `getTimezoneOffset`), and incidents are bucketed with `DATE(created_at + INTERVAL offset MINUTE)`. Reports take `[from, to)` as ISO-8601 **with offset** (`2026-12-15T00:00:00+05:30`), so "Yesterday" means the reader's yesterday. Limitation: a fixed offset ignores a DST change inside the window. Windows are capped at 92 days, and report endpoints are throttled to 30/min.
- **CSV** (`reports/csv.ts`): RFC 4180 quoting, CRLF, a UTF-8 BOM for Excel, ISO-8601 UTC timestamps. **Formula injection** is neutralised: cells starting with `=`, `+`, `-`, `@`, tab or CR get a leading apostrophe, because service names and titles are user-provided. Numbers stay numeric. Sent with `Content-Disposition: attachment` and `Cache-Control: no-store`; the frontend downloads it through the authenticated Axios client as a blob.
- **Charts** (dataviz guidance):
  - headline numbers are **stat tiles**, not charts;
  - the incident trend is a **stacked bar** with severity on an **ordinal ink ramp** (`--sev-low … --sev-critical`, validated: monotone lightness, visible steps, light end ≥ 2:1). Red stays reserved for health state;
  - slowest services are **ranked horizontal bars** in plain HTML, with the "slow" threshold marked and bars past it in the warn color;
  - the failures table is the table view.
- **Bundle:** chart components are lazy-loaded (`React.lazy`), so Recharts (~113 kB gzipped) loads only when a chart is shown. The Vite chunk-size warning is gone.
- **Precision note:** `resolved_at`, `recovered_at` and `acknowledged_at` are `DATETIME` (whole seconds) while `created_at` is `DATETIME(6)`, so durations can be under-reported by less than 1 s.

### ADR-015: Brand and shell
- **Logo** (`LogoMark`, `public/favicon.svg`, `docs/brand/logo-mark.svg`): the product's three status shapes (healthy circle, degraded diamond, unhealthy triangle) rise diagonally inside an ink tile, a signal escalating. It is monochrome on purpose, because color in this product only ever means a service's state. The wordmark reads "Production Monitoring / Incident intelligence". It replaced Vite's default purple favicon.
- **Navigation** is grouped by the reader's job (Monitor, Respond, Analyze, Admin) with custom 18 px line icons of equal weight. The active item gets an ink edge bar. The user block has an initials avatar and an icon-only sign-out button with an accessible label.
- **Sign-in** is a split screen: an ink brand panel with a plain headline and the **status legend**, so users learn the visual language before the first dashboard, next to the form. There are no numbers on this screen, because nothing there is live data. Below 900 px the panel is hidden and the logo sits above the form.
- **Dashboard hero:** `StatusBanner` sums up the worst current state in one sentence from the overview API (ok / warn / fail), with "View incidents" when incidents are active. It is the most characteristic element of a monitoring product.
- **Mobile:** the sidebar becomes a sticky top bar (logo mark, scrollable icon nav, avatar actions). Banners, tiles and timelines stack.
- **Dev note:** after large stylesheet rewrites the Vite dev server once kept serving a stale `index.css` (its watcher missed the change; production builds were unaffected). `touch src/index.css` forces a reload.

### ADR-016: Free hosting, a sleeping server and a read-only demo
- **Topology:** Vercel (static React) → Vercel rewrite of `/api/*`, `/health`, `/ready` → Render free web service (NestJS: API + in-process scheduler) → TiDB Cloud Starter over TLS. The rewrite keeps the browser on one origin, so the `SameSite=Strict` HttpOnly cookie model (ADR-008) is unchanged.
- **Why not all on Vercel:** serverless functions can't host a 10-second scheduler, and Vercel's free scheduling runs at most every 15 minutes. **Why not Railway:** its free credit is too small to run all month. **Why TiDB:** it's MySQL-compatible, so there's no port, and the free tier throttles rather than bills (Aiven's free MySQL was retired).
- **A sleeping host is by design** (the user's choice: no keep-awake pinger). Render sleeps after 15 minutes idle, so monitoring runs only while the demo is used. The engine needed nothing new to resume: every service is overdue, the lease claim picks them all up, and in-flight leases from a killed process expire on their own (ADR-011). Additions:
  - **Streaks reset after a gap:** if a service's last check is older than 3 × the interval, its consecutive counters restart, so "3 failures in a row" never spans hours of sleep. Health status is kept: an UNHEALTHY service still needs real recoveries.
  - `GET /monitoring/status` reports `startedAt`, and the dashboard states when monitoring last started.
  - The client timeout is 70 s, and the full-page loader turns into "Waking up the server…" after 4 s.
- **Read-only demo:** `DEMO_READONLY_EMAILS` marks accounts as `readOnly` (on login, `/auth/me` and every request). `ReadOnlyGuard` (a global guard after authentication) refuses any non-GET from them with 403, and the UI hides their action buttons. Public routes (login, refresh, logout) are unaffected. `seed:demo` refuses to create the demo account unless it is listed as read-only.
- **Proxies:** `TRUST_PROXY=2` (Vercel + Render). Express then takes the client IP from the trusted part of `X-Forwarded-For`, so rate limits and audit logs see the real visitor; a client can't spoof it by adding its own header values. Covered by an e2e test.
- **Database TLS:** `DB_SSL=true` → mysql2 `ssl: { minVersion: 'TLSv1.2', rejectUnauthorized: true }` using system CAs.
- **Operations without a server shell** (Render free has none): migrations run in `start:render` before the app starts. `user:create-admin` and `seed:demo` run from a laptop with the hosted database's settings exported. The migration CLI no longer requires `JWT_ACCESS_SECRET`. Every script loads `.env` only if it exists (`--env-file-if-exists`), so CI and hosts use real environment variables.
- **CI** (`.github/workflows/ci.yml`): backend lint, typecheck, unit, e2e against a MySQL 8.4 service container **deliberately set to a non-UTC zone** (Asia/Kolkata) to prove ADR-013, then build. Frontend lint, tests and build.
- **TiDB compatibility** is verified against the real cluster by running the migrations and the full e2e suite there (DEPLOYMENT.md, step 2). TiDB documents generated-column indexes as supported. Adding *stored* generated columns with `ALTER TABLE` is not supported in TiDB, and our migrations only create them in `CREATE TABLE`. Foreign keys became GA in TiDB 8.5; integrity does not depend on them alone (soft deletes, guards in the services).

### ADR-017: Locking reads for every check-then-write (MySQL and TiDB)
Running the full e2e suite on **TiDB v8.5.3** (116/117 on the first run) exposed a real portability bug: two admins demoting each other at the same moment **both succeeded on TiDB**, leaving zero admins.

**Cause:** `update()` locked the admin rows with `SELECT … FOR UPDATE`, then counted the remaining admins with a **plain** read. A plain read uses the transaction's snapshot. **MySQL** takes that snapshot at the first plain read (after the lock wait), so it saw the other admin's committed demotion. **TiDB** takes it when the transaction **starts**, so after waiting it still saw the other admin as active.

**Rule:** any read that a write decision depends on, inside a transaction, is a **locking read** (`setLock('pessimistic_write')`), because locking reads return the latest committed rows on both engines. Applied to the last-admin count (`UsersService`) and the open-incident check before deleting a service (`ServicesService`); every other check already used a locking read or a conditional `UPDATE … WHERE`.

**Verified:** TiDB race test 3/3 after the fix, both delete-guard tests on TiDB, full suite 117/117 on MySQL.
