# Project Status

**Current phase:** Phase 2 complete ✅ (on branch `feature/phase-2-auth`, not yet committed). Next: Phase 3 (service management).
**Last updated:** 2026-12-15 (Phase 2)

> New session? Read this file and ARCHITECTURE.md, then inspect the code before changing anything. Never re-implement what is listed as done.

## Phase overview

| Phase | Scope | Status |
|---|---|---|
| 1 | Project setup | ✅ Complete (2026-12-15) |
| 2 | Database schema + authentication | ✅ Complete (2026-12-15) |
| 3 | Service management | ⏳ Not started |
| 4 | Monitoring engine | ⏳ Not started |
| 5 | Incidents, alerts, audit | ⏳ Not started |
| 6 | Analytics and reports | ⏳ Not started |
| 7 | Testing, Docker, CI, deployment readiness | ⏳ Not started |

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
| Manual click-through in a browser | ⏳ not done (Chrome extension not connected) |

### Bugs found and fixed
- The generated migration hardcoded the database name in `typeorm_metadata` inserts → now read from the connection.
- **Deadlock** when two admins demoted each other at once (500) → every admin update locks all admin rows in id order first; deadlocks or lock timeouts are mapped to 409.
- Theft detection also fired for the victim's other devices → only flagged when live sessions were actually revoked.
- The login response showed `lastLoginAt: null` → it now returns the just-recorded time.

### Decisions
- ADR-008 (auth design) in ARCHITECTURE.md. `@nestjs/jwt` + `bcrypt` were chosen over the new `@nestjs/authentication` 0.x package.
- Unknown routes answer 404 before authentication (Nest routes before guards).

## Known issues
- None.

## Pending / next
- **Phase 3:** services CRUD with SSRF-safe URL validation, search and pagination, React service pages.
- Phase 4: retention job for old `health_checks` and expired `refresh_tokens`.
- Phase 7: a production admin bootstrap command (seed is dev-only); shared throttler storage (Redis) for multiple instances; `trust proxy` setting behind a load balancer.
- Git: Phase 2 work is uncommitted on `feature/phase-2-auth`. Commit only when the user asks, with no AI co-author lines.
