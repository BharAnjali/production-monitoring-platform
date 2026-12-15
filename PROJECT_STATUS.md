# Project Status

**Current phase:** Phase 7 (deployment readiness, scoped for a free portfolio demo) complete on `feature/phase-7-deploy`, not yet committed. Next: deploy (DEPLOYMENT.md) and the portfolio site.
**Last updated:** 2026-12-15 (Phase 6)

> New session? Read this file and ARCHITECTURE.md, then inspect the code before changing anything. Never re-implement what is listed as done.

## Phase overview

| Phase | Scope | Status |
|---|---|---|
| 1 | Project setup | ✅ Complete (2026-12-15) |
| 2 | Database schema + authentication | ✅ Complete (2026-12-15), merged to develop (PR #2) |
| 3 | Service management | ✅ Complete (2026-12-15), merged to develop (PR #3) |
| 4 | Monitoring engine | ✅ Complete (2026-12-15), merged to develop (PR #4) |
| 5 | Incidents, alerts, audit | ✅ Complete (2026-12-15), merged to develop |
| 6 | Analytics and reports | ✅ Complete (2026-12-15), merged to develop (PR #6) |
| 7 | Deployment readiness (free demo hosting) | ✅ Complete (2026-12-15) |

## Phase 1 — Project setup

### Implemented
- Monorepo at `GitHub/projects/production-monitoring-platform`, Git initialized here only (branch `main`, no commits yet, no remote).
- **Backend** (NestJS 12, TypeScript, ESM):
  - Env validation with class-validator (`src/config/env.validation.ts`); the app won't boot with invalid config.
  - TypeORM + MySQL via `forRootAsync`, `synchronize: false`, UTC timestamps, shared options for app and CLI (`src/database/typeorm.options.ts`, `src/database/data-source.ts`).
  - Migration scripts (`migration:generate/run/revert/show`), `db:check` connectivity script.
  - `HealthModule`: `GET /health` (liveness), `GET /ready` (MySQL `SELECT 1`, 503 when down).
  - Helmet, CORS from `CORS_ORIGINS`, global `ValidationPipe` (whitelist, forbid unknown), `/api/v1` prefix, Swagger at `/docs`, JSON logger with redaction, shutdown hooks.
  - Removed scaffold extras `@nestjs/observe` and `@nestjs/mau` (ADR-007).
- **Frontend** (React 19 + Vite):
  - Folder structure `api, assets, components, context, hooks, layouts, pages, routes, styles, utils`.
  - Central Axios client (`src/api/client.js`), Vite proxy to the backend (ADR-002).
  - Design tokens (`src/styles/tokens.css`), reusable `StatusBadge`.
  - `/status` page showing real backend + MySQL readiness from `GET /ready`.
  - Vitest + React Testing Library set up.
- Root `.gitignore`, `README.md`, `ARCHITECTURE.md`, this file. `.env.example` in both apps.

### Commands used
```
npm create vite@latest frontend -- --template react
npx @nestjs/cli new backend --package-manager npm --skip-git --strict
backend:  npm i @nestjs/config @nestjs/typeorm typeorm mysql2 class-validator class-transformer helmet @nestjs/swagger
frontend: npm i react-router-dom axios recharts
          npm i -D vitest @testing-library/react @testing-library/jest-dom @testing-library/user-event jsdom
```

### Verification results
| Check | Result |
|---|---|
| Backend `npm run build` | ✅ pass |
| Backend `npm run lint` / `typecheck` | ✅ pass |
| Backend unit tests (`npm test`) | ✅ 7/7 pass (env validation, health controller) |
| Frontend `npm run build` / `lint` | ✅ pass |
| Frontend tests (`npm test`) | ✅ 5/5 pass (StatusBadge, SystemStatusPage) |
| Frontend dev server starts (`npm run dev`) | ✅ 200 on http://localhost:5173 |
| `.env` files ignored by Git | ✅ verified with `git check-ignore` |
| MySQL connectivity (`npm run db:check`) | ✅ MySQL 8.4.13, database `production_monitoring`, via Unix socket |
| Backend starts | ✅ `/health` 200, `/ready` 200 (DB up), unknown route 404 JSON |
| Swagger | ✅ `/docs` 200 (UI scripts are same-origin, compatible with Helmet CSP), `/docs-json` 200 |
| Security headers / CORS | ✅ Helmet CSP + nosniff present; `http://localhost:5173` allowed, other origins not |
| Logs | ✅ JSON lines on stdout; no password in logs |
| Frontend → backend via Vite proxy | ✅ `GET http://localhost:5173/ready` 200 |
| Backend e2e (`npm run test:e2e`) | ✅ 2/2 pass (real MySQL) |

### Bugs found and fixed
- MySQL 8 `caching_sha2_password` over TCP needs the server RSA key (driver refuses to fetch it without TLS) → added optional `DB_SOCKET_PATH`; local dev connects through the Unix socket.
- `.env` password containing `#` must be wrapped in double quotes (unquoted `#` starts a comment; extra inner quotes become part of the value).
- `validateEnv` crashed outside Nest (tests, CLI) with `Reflect.getMetadata is not a function` → import `reflect-metadata` in that file.
- Status page reported the backend as down when `/ready` answered 503 (backend up, DB down) → backend is "up" whenever it returns its own JSON body.

## Phase 2 — Database schema and authentication

### Implemented
- **Schema:** 8 tables (`users`, `refresh_tokens`, `services`, `health_checks`, `incidents`, `alerts`, `incident_notes`, `audit_logs`) in migration `1797315236837-InitialSchema`, documented with diagrams in ARCHITECTURE.md.
  - Uniqueness enforced by MySQL: email; service name per environment (live services only, via a generated column); one unresolved incident per service (generated column + UNIQUE); one alert per incident.
  - Explicit FK actions (RESTRICT for history, SET NULL for authors, CASCADE for tokens and checks), indexes for every planned filter, UTC, snake_case naming strategy.
  - Entities exist for all tables; modules for services, incidents and alerts arrive in later phases.
- **Auth (backend):** register (flag-gated, always DEVELOPER), login, refresh (rotation + theft detection + 30 s grace), logout, `/auth/me`; JWT in HttpOnly SameSite=Strict cookies plus optional Bearer; timing-safe login; bcrypt cost 12; password policy 10–72 characters with a letter and a digit.
- **Authorization:** global `JwtAuthGuard` (user reloaded every request) + `RolesGuard` with `@Public()` / `@Roles()`.
- **Users admin API** (ADMIN): list (pagination, search, role/status filters), get, create with role, update name/role/status. Can't change yourself; last active admin protected with ordered row locks; deactivation revokes sessions.
- **Audit log** (base): registrations, logins, logouts, role and status changes, token-reuse detection.
- **Cross-cutting:** global exception filter (one error shape; duplicate → 409, lock conflict → 409, unknown → generic 500 logged), throttling (global 100/min, auth 5/min), cookie-parser, Swagger cookie and bearer auth, `configureApp()` shared by `main.ts` and the e2e tests.
- **Seed:** `npm run seed` creates admin@pmp.local, dev@pmp.local, oncall@pmp.local (password = `SEED_DEFAULT_PASSWORD` in `.env`); refuses production; idempotent.
- **Frontend:** AuthProvider (session check on load, `auth:session-expired` event), Axios 401 → single-flight refresh → replay, `ProtectedRoute` / `RoleRoute` / `GuestOnlyRoute`, sidebar `AppLayout`, Login, Register, Users admin page (search, filters, pagination, create, role change, deactivate with confirmation), 403 and 404 pages, responsive styles.
- **Postman:** `docs/postman/production-monitoring.postman_collection.json`.

### Verification results
| Check | Result |
|---|---|
| Migration runs; entities vs. schema drift check | ✅ "No changes in database schema were found" |
| Backend unit tests | ✅ 36/36 (env, guards, password, auth service, DTOs, health) |
| Backend e2e (real MySQL test DB) | ✅ 36/36 (register, login, cookies, RBAC, refresh rotation, theft detection, admin rules, pagination, validation, 429) |
| Concurrent admin demotion race | ✅ 8/8 repeated runs, no 500 |
| Frontend tests | ✅ 36/36 (refresh interceptor, forms, route guards, users page) |
| Lint / typecheck / build (both apps) | ✅ clean |
| Full flow through the Vite proxy (curl) | ✅ login sets HttpOnly cookies, me, 403 for developer on /users, refresh, logout, admin list |
| Passwords in logs | ✅ none |
| Browser click-through (Chrome, 12-step checklist) | ✅ all 12 pass: redirect when signed out, form validation, wrong password, admin login, HttpOnly cookies invisible to JS and empty localStorage, search and filters, add user, role change, deactivate with confirm, developer gets Access denied, silent refresh after the access token is invalidated, narrow layout, registration; no console errors |

### Bugs found and fixed
- The generated migration hardcoded the database name in `typeorm_metadata` inserts → now read from the connection.
- **Deadlock** when two admins demoted each other at once (500) → every admin update locks all admin rows in id order first; deadlocks or lock timeouts are mapped to 409.
- Theft detection also fired for the victim's other devices → only flagged when live sessions were actually revoked.
- The login response showed `lastLoginAt: null` → it now returns the just-recorded time.
- Found in the browser: registration signed the user in but left "Last sign-in: Never" → registration now records the login.
- Found in the browser: Users table columns shifted when filters changed the rows → fixed column widths.

### Decisions
- ADR-008 (auth design) in ARCHITECTURE.md. `@nestjs/jwt` + `bcrypt` were chosen over the new `@nestjs/authentication` 0.x package.
- Unknown routes answer 404 before authentication (Nest routes before guards).

## Phase 3 — Service management

### Implemented
- **Backend `ServicesModule`:** `GET /services` (any user; filters environment, healthStatus, monitoringEnabled, search; `sort=health` worst first by default, also `name` and `updated`; pagination), `GET /services/stats` (real counts by environment and health), `GET /services/:id`, and ADMIN-only `POST`, `PATCH` (edit, pause or resume monitoring) and `DELETE` (soft delete; 409 while an incident is unresolved). A URL change resets health to UNKNOWN. Duplicate name per environment returns 409 (enforced by the database, safe under concurrency). Audit entries: SERVICE_CREATED, SERVICE_UPDATED, SERVICE_DELETED, MONITORING_PAUSED, MONITORING_RESUMED (with before and after values).
- **SSRF guard `UrlSafetyService`** (ADR-009): syntax, internal host names, DNS resolution with every address vetted, IPv4 and IPv6 blocked ranges, injectable resolver. New setting `MONITOR_ALLOW_PRIVATE_TARGETS` (default false).
- **Seed:** 6 services pointing at real public test endpoints (OK, slow, failing, paused). Health stays UNKNOWN until real checks run.
- **Frontend design system** (ADR-010): tokens, Atkinson Hyperlegible Next, status shape glyphs, light sidebar with the user menu, flat tables, responsive fixes. Existing pages (login, users, status) restyled.
- **Frontend pages:** Services list (environment tabs with real counts, search and filters, worst-first table, empty states for first run, no matches and errors), service detail (facts, pause or resume, edit, honest "no checks yet" history, typed-name delete), add and edit form (client validation that mirrors the backend; server SSRF and duplicate-name errors shown next to their field).
- **Postman:** Services folder added, including an SSRF example request.

### Verification results
| Check | Result |
|---|---|
| Backend unit tests | ✅ 73/73 (37 new SSRF-guard cases: encodings, IPv6, mapped addresses, DNS answers) |
| Backend e2e (test DB, fake DNS) | ✅ 68/68 (32 new: CRUD, RBAC, 10 unsafe URLs, uniqueness and concurrency, filters, sort, pagination, stats, soft delete, open-incident guard) |
| Frontend tests | ✅ 63/63 (glyphs, services list, form, detail with delete confirmation) |
| Lint / typecheck / build (both apps) | ✅ clean |
| Browser review (Chrome) | ✅ list, detail, SSRF refusal shown at the URL field, add with real DNS, typed delete, narrow-screen layout via 390 px frames; no console errors |

### Bugs found and fixed
- The SSRF block list contained `::ffff:0:0/96`, which Node's BlockList also applies to plain IPv4, so **every** URL was refused (caught by unit tests).
- Sorting worst-first with TypeORM `skip/take` and a join produced a 500 → switched to `offset/limit` (safe because the only join is many-to-one).
- Visual review: misaligned Response heading, cramped narrow layout (wrapping nav, clipped environment tabs, truncated health labels, wrapping buttons) → fixed.

### Phase 2 follow-ups (made after the Phase 2 commit, carried on this branch)
- Registration now records `lastLoginAt` (it signs the user in).
- Users table uses fixed column widths.

## Phase 4 — Monitoring engine

### Implemented
- **Migration `MonitoringEngine`:** `services.consecutive_failures`, `consecutive_successes`, `next_check_at`, `lease_owner`, `lease_until`, plus index `(monitoring_enabled, next_check_at)`. Fully reversible.
- **`MonitoringService`:** 10 s tick through `SchedulerRegistry`; atomic DB-lease claims (no overlap within a process or across instances; expired leases are reclaimed); concurrency-limited checks; conditional result writes (lease still held and URL unchanged); per-check error isolation; health-transition logging; in-memory run status.
- **`HttpProbe`:** SSRF re-check at check time, socket pinned to the vetted IP, manual redirect following with every hop re-checked, header-only reads, one deadline, readable error messages.
- **`health-rules.ts`:** UP / DEGRADED / DOWN classification and streak-based transitions (failure threshold 3, recovery threshold 2, degraded above 2000 ms), all configurable.
- **`RetentionService`:** hourly batched deletion of old health checks and stale refresh tokens.
- **API:** `GET /services/:id/health-checks` (paginated, result filter), `…/summary?hours=` (uptime, average, p95), `…/series?hours=` (about 48 buckets, gaps kept), `POST /services/:id/check` (admin, throttled), `GET /monitoring/status`. The services list now includes `recentResults` (last 30, via `ROW_NUMBER()`). Resuming monitoring or changing the URL makes a service due immediately and resets its streaks.
- **13 new settings** (`MONITOR_*`, `HEALTH_CHECK_RETENTION_DAYS`), validated at startup.
- **Seed:** 24 h of synthetic history for never-checked seed services (statuses derived with the real rules); `SEED_HISTORY=false` skips it.
- **Frontend:** heartbeat strip (height + color), live list (30 s polling while visible), service history (summary, Recharts response-time chart with failure shading, slow threshold, tooltip; check log with filter and pagination), Check now, monitoring-engine panel on System status. Amber re-tuned after palette validation (ADR-011).

### Verification results
| Check | Result |
|---|---|
| Backend unit tests | ✅ 99/99 (16 health-rule cases; 10 probe tests against a real local HTTP server: pinned IP, timeout, refused connection, redirects, redirect to internal refused, endless body) |
| Backend e2e | ✅ 83/83 (15 new: due-only claiming, single shared run, **two instances at once → each service checked exactly once** (6/6 repeats), foreign and expired leases, error isolation, URL-changed discard, a full status sequence, resume or URL reset, Check now RBAC/409/404, history, summary math, series buckets, `recentResults`, retention) |
| Frontend tests | ✅ 75/75 |
| Lint / typecheck / build / schema drift | ✅ clean (Vite warns about chunk size because of Recharts; acceptable for now) |
| **Live run on real network** (the user's `start:dev`) | ✅ echo-failing went DEGRADED → UNHEALTHY after 3 × 503; echo-slow DEGRADED (3.9 s); others HEALTHY; one check per service every 60 s; no stuck leases |
| Browser review (Chrome) | ✅ list heartbeats, failing-service chart shading, degraded chart, check log, engine panel; no console errors |

### Bugs found and fixed
- Resuming monitoring didn't make the service due at once: the reset ran before the toggle was recorded (e2e test).
- Chart: the newest bucket had zero width (axis ended at its start), so current failures weren't shaded → the domain now extends one bucket.
- Chart: no tooltip for failure-only buckets (`filterNull`), and lone points were invisible → isolated-point dots.
- Every historical failure in the check log pulsed → pulse limited to the current status.
- The status panel was overwritten by empty ticks → keeps the last run that checked something, plus a separate last-tick time.
- Palette validation: amber vs red ΔE 2.5 for deuteranopes → `#b07d00` for marks, `#8a6200` for text.
- (Dev-process note) A diagnostic script read MySQL DATETIMEs as local time and showed times 5½ h off. The app itself uses `timezone: 'Z'` and `UTC_TIMESTAMP()` throughout.

## Phase 5 — Incidents, alerts, audit

### Implemented
- **`incident-rules.ts`** (pure): environment-based severity, `decideAutomation` (open / failure recurred / auto-resolve / record recovery / none), manual transitions (resolved is final).
- **`IncidentAutomationService`:** runs inside the monitor's result transaction; opens incident + alert (duplicate-safe through the unique index); records recovery or auto-resolves (`INCIDENT_AUTO_RESOLVE`, default true, OPEN incidents only); clears recovery on relapse; closes the alert; audits everything as the system.
- **Incidents API** (any signed-in user): list (status incl. ACTIVE, severity, service, search, pagination), stats, detail, PATCH triage (status OPEN<->INVESTIGATING, severity), POST resolve (note required, resolver recorded, alert resolved, notes kept), notes, timeline (audit events + notes, actors).
- **Alerts API:** list by status, stats, acknowledge (conditional update, 409 names the winner, moves the incident to INVESTIGATING).
- **12 new audit actions**; every incident event is logged under entity INCIDENT for a one-query timeline.
- **UTC sessions** (ADR-013): `utcMysqlDriver` sets `time_zone = '+00:00'` on every pooled connection; regression tests added.
- **Frontend:** Incidents page (status tabs with real counts, severity filter, search, recovered marker), incident detail (status + severity, service link and heartbeat, acknowledge, start investigating / back to open, severity select, recovery callout, resolve form with required note, resolution summary, readable timeline, notes), Alerts page (tabs, acknowledge with lost-race handling, empty state), nav badges (30 s + instant refresh after actions), severity meter, incident status shapes.
- **Postman:** Incidents and Alerts folders.

### Verification results
| Check | Result |
|---|---|
| Backend unit tests | ✅ 113/113 (14 new incident-rule cases) |
| Backend e2e | ✅ 99/99 (15 new: auto-open once, no duplicates while failing, auto-resolve with full audit trail, investigating + recovery + relapse, new incident after manual resolution, **5 concurrent automations → 1 incident** (6/6 repeats), staging severity, list/filter/stats, triage rules, resolve rules, notes after resolution, ordered timeline with unique keys, acknowledge + **simultaneous acknowledge → one winner** (6/6), alert list/stats, delete guard; plus 2 UTC regression tests) |
| Frontend tests | ✅ 91/91 |
| Lint / typecheck / build (both apps) | ✅ clean |
| Live (the user's `start:dev`, real network) | ✅ echo-failing (still failing) opened incident #1, LOW severity (development) with an alert; acknowledged in the browser → INVESTIGATING, timeline updated |
| Browser review | ✅ incidents list, detail, acknowledge, alerts tabs; no console errors |

### Bugs found and fixed
- **Time-zone bug present since Phase 2:** DB-defaulted timestamps were stored in the session zone (IST) but read as UTC, so they showed 5½ h in the future (also "Added 5:50 PM" on service pages in Phase 3, which went unnoticed then). Fixed with UTC sessions; regression tests added.
- Timeline note ids collided with event ids (typecheck caught it).
- Incidents list: page navigation reset to page 1; a middle-dot meta string replaced.
- Nav badges stayed stale after acknowledging → instant refresh event.
- A selected segmented tab looked unselected on hover (CSS specificity).

## Phase 6 — Analytics and reports

### Implemented
- **`AnalyticsModule`:** `GET /analytics/overview?hours=` (services by health and paused, checks and uptime and average response, active incidents by severity, opened/resolved, MTTA, MTTR), `GET /analytics/services?hours=` (per service, most failures first), `GET /analytics/incident-trend?days=&tzOffsetMinutes=` (per viewer-local day and severity, gap days included).
- **`ReportsModule`:** `GET /reports/:type?from&to&format=json|csv` for `incident-summary`, `service-health`, `response-times` (p95 via `CUME_DIST`), `incident-severity`. `[from, to)` with offset, at most 92 days, throttled 30/min. CSV with safe quoting, BOM, formula-injection guard, attachment headers.
- **Frontend:** Dashboard as home (stat tiles linked to their pages, 24 h / 7 d window, 60 s refresh, per-panel loading/empty/error states), lazy-loaded charts (incident trend: stacked bars with the validated ordinal ramp; slowest services: ranked bars with threshold), failures table; Reports page (4 report types, Today / Yesterday / 7 / 30 days / custom in local calendar, summary + preview table, CSV download through the authenticated client). Nav gains Dashboard (first) and Reports.
- **Bundle split:** Recharts moved out of the main chunk; the Vite warning is gone.

### Verification results
| Check | Result |
|---|---|
| Backend unit tests | ✅ 124/124 (11 CSV: quoting, BOM, CRLF, formula injection, numbers, dates) |
| Backend e2e | ✅ 109/109 (10 new, all against hand-computed fixtures: overview, per-service stats, trend days, **time-zone day boundary (UTC vs IST)**, 4 report types, CSV headers/escaping/injection, window validation) |
| Frontend tests | ✅ 111/111 (dashboard, reports incl. local-day ranges and CSV download, format helpers) |
| Lint / typecheck / build | ✅ clean; no chunk warning |
| Browser review (live data) | ✅ dashboard tiles/charts/table, reports preview (incident summary, response times with real p95); no console errors |

### Bugs found and fixed
- Test fixtures mixed millisecond offsets with whole-second columns, so durations came out 1 s short. Fixed by anchoring fixtures to one whole-second "now" (precision difference documented in ADR-014).
- (Visible, not a code bug) Dev incident #1 predates ADR-013, so the dashboard shows a negative time to acknowledge and the report a negative duration for it. Clean data computes correctly (e2e).

## UI and brand polish (between Phases 6 and 7)

### Implemented
- Logo mark + wordmark (`Logo`, `LogoMark`), new favicon (replaces Vite default), `theme-color` and description meta, `docs/brand/logo-mark.svg`.
- Sidebar: grouped navigation (Monitor / Respond / Analyze / Admin), custom line icons (`Icon`), active edge bar, initials avatar, icon sign-out.
- Sign-in / register: split layout with brand panel (headline, status-shape legend; no data), mobile fallback with logo.
- Dashboard: `StatusBanner` hero (worst state first, real data, link to incidents).
- Old shell/auth CSS removed (not overridden); mobile rules consolidated.
- See ADR-015.

### Verification
| Check | Result |
|---|---|
| Frontend tests | ✅ 115/115 (4 new StatusBanner cases) |
| Lint / build | ✅ clean |
| Browser (desktop + 390 px frames) | ✅ dashboard, sign-in, register, incident detail; no console errors |

- Dev database reset (user-approved) with the new guarded `npm run db:reset -- --confirm <db>`: refuses production and needs the exact name. Verified afterwards: 0 rows with future timestamps, and the live engine re-opened the echo-failing incident with a correct `created_at`.
- README screenshots (`docs/screenshots/`) taken from the clean data.
- Response-time chart: the axis now fits the data; the "slow" line is drawn only when the data comes within 50% of it (fast services were flattened against the bottom).

### Issues found and fixed
- The Vite dev server served a stale stylesheet (watcher missed the rewrite) → `touch` forced a reload; documented in ADR-015.
- Sign-in copy wrapped too narrowly, cramped card heading, banner icon wrapping on mobile → fixed after screenshots.

## Phase 7 — Deployment readiness (scoped with the user)

Target (user decision): free hosting on **Vercel + Render + TiDB Cloud Starter**, **no keep-awake pinger**, so monitoring runs only while the demo is used. Docker, Playwright and multi-instance hardening were dropped as unnecessary for a portfolio demo.

### Implemented
- **Backend:** `DB_SSL` (verified TLS), `TRUST_PROXY` (real client IP behind proxies), `DEMO_READONLY_EMAILS` + `DemoPolicy` + global `ReadOnlyGuard` (`readOnly` on login and `/me`), streak reset after gaps (`STALE_AFTER_INTERVALS = 3`), `startedAt` in monitoring status, migration CLI without the JWT secret.
- **Scripts:** `--env-file-if-exists` everywhere; `migration:run:prod`, `start:render`, `user:create-admin` (password from env, policy-checked), `seed:demo` (production-safe, refuses unless the demo account is read-only; no synthetic history); shared demo data (`seeds/demo-data.ts`).
- **Frontend:** 70 s client timeout; "Waking up the server…" after 4 s; demo-login helper on sign-in (`VITE_DEMO_*`); "Read-only demo" pill; actions hidden for read-only users; dashboard note on when monitoring started.
- **Config:** `frontend/vercel.json` (API rewrites, SPA fallback, immutable asset caching), `render.yaml` (free plan, Singapore, migrations on start, health check, secrets via dashboard), `.nvmrc` + `engines`, `.github/workflows/ci.yml`, `DEPLOYMENT.md`, env examples, ADR-016.

### Verification
| Check | Result |
|---|---|
| Backend unit tests | ✅ 133/133 (read-only guard, demo flag) |
| Backend e2e | ✅ 117/117, also run **with no .env file** as in CI (8 new: demo read-only end to end with nothing written, case-insensitive matching, real client IP through 2 proxies, streak reset after a 1 h gap vs a recent streak, startedAt) |
| Frontend tests | ✅ 117/117 (waking message, read-only incident page) |
| Lint / typecheck / builds | ✅ clean |
| Safety checks of CLI scripts | ✅ create-admin (bad email, weak password) and seed:demo (no --confirm, demo not read-only) refuse before touching the database |
| Migration CLI without .env or JWT secret | ✅ |
| `ci.yml`, `render.yaml`, `vercel.json` | ✅ parse |
| TiDB itself (v8.5.3, TLS 1.3) | ✅ migrations OK (generated columns, unique indexes, foreign keys); e2e 116/117 → locking-read fix (ADR-017) → race test 3/3 on TiDB, 117/117 on MySQL |

### Found and fixed during the first Render deploy
- Build failed: `render.yaml` sets `NODE_ENV=production`, so `npm ci` skipped devDependencies (Nest CLI). Reproduced locally; fixed with `npm ci --include=dev`.

### Found and fixed while writing the guide
- A local `DB_SOCKET_PATH` from `.env` would have silently overridden the TiDB host → the guide sets it to empty explicitly.
- The migration CLI demanded `JWT_ACCESS_SECRET` → it now uses a placeholder.

## Known issues
- After signing in, users return to the page they originally requested. If that was admin-only and they are a developer, they land on "Access denied" (standard behaviour; could redirect home instead).

## Pending / next
- **Deploy:** TiDB done (schema migrated, admin created by the user, demo account + services seeded). Next: Render (step 4), then vercel.json + Vercel (step 5). Then the live URL in the README.
- Make the GitHub repo **public** for the portfolio (the CI badge and screenshots render only for public repos). The user decides.
- Portfolio website (a separate project) linking to this demo.
- Git: Phase 7 is uncommitted on `feature/phase-7-deploy`. Commit only when the user asks, with no AI co-author lines.
