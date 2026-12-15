# Project Status

**Current phase:** Phase 1 complete ✅. Next: Phase 2 (database schema + authentication), not started.
**Last updated:** 2026-12-15

> New session? Read this file and ARCHITECTURE.md, then inspect the code before changing anything. Never re-implement what is listed as done.

## Phase overview

| Phase | Scope | Status |
|---|---|---|
| 1 | Project setup | ✅ Complete (2026-12-15) |
| 2 | Database schema + authentication | ⏳ Not started |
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

## Known issues
- None.

## Pending / next
- Phase 2: design the 7-table schema (explain relationships first), entities + first migration, registration/login, JWT in HttpOnly cookie, RBAC, rate limiting on auth routes, auth tests.
- Before Docker (Phase 7): MySQL in a container is reached over TCP, so either enable TLS or use a dedicated app user; decide then.
- First Git commit not made yet; nothing pushed.
