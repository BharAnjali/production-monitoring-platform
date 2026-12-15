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
| AuthModule, UsersModule | Registration, login, JWT cookies, RBAC (ADMIN, DEVELOPER) | 2 |
| ServicesModule | Monitored service CRUD, search, pagination, SSRF-safe URL validation | 3 |
| MonitoringModule, HealthChecksModule | Scheduled checks, thresholds, locking, retention | 4 |
| IncidentsModule, AlertsModule, AuditLogsModule | Detection, deduplication, lifecycle, notes, audit | 5 |
| AnalyticsModule, ReportsModule | Aggregations, dashboard, CSV reports | 6 |

The data model (7 tables) is designed and documented at the start of Phase 2.
