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
| MonitoringModule, HealthChecksModule | Scheduled checks, thresholds, locking, retention | 4 |
| IncidentsModule, AlertsModule, AuditLogsModule | Detection, deduplication, lifecycle, notes, audit | 5 |
| AnalyticsModule, ReportsModule | Aggregations, dashboard, CSV reports | 6 |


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
