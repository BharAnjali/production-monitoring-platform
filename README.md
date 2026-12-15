# Production Monitoring & Incident Intelligence Platform

<img src="docs/brand/logo-mark.svg" alt="" width="48" height="48">

An internal platform for development teams to monitor the availability and response time of their services, detect incidents automatically from repeated failures, manage alerts, investigate incidents with a full timeline, and analyze reliability over time.

[![CI](https://github.com/BharAnjali/production-monitoring-platform/actions/workflows/ci.yml/badge.svg)](https://github.com/BharAnjali/production-monitoring-platform/actions/workflows/ci.yml)

> Status: **Phase 7 (deployment readiness) complete.** Live demo: _add your Vercel URL here after deploying_ (read-only demo login is shown on the sign-in page). See [PROJECT_STATUS.md](PROJECT_STATUS.md) for progress and [ARCHITECTURE.md](ARCHITECTURE.md) for design decisions.

## Live demo and hosting

Hosted for free: **Vercel** (frontend) → **Render** (NestJS API + scheduler) → **TiDB Cloud Starter** (MySQL-compatible). Step-by-step guide: [DEPLOYMENT.md](DEPLOYMENT.md).

The free backend sleeps when nobody is using it, so monitoring runs **while the demo is in use**. The first visit takes up to a minute to wake the server (the app says so), and the dashboard shows when monitoring last started. The public demo account is **read-only**: the server refuses every change from it.

## Screenshots

| Dashboard | Services |
|---|---|
| ![Dashboard: status banner, live counts, uptime, incident trend and slowest services](docs/screenshots/dashboard.jpg) | ![Services list: worst health first, environment tabs and a heartbeat strip of the last 30 checks](docs/screenshots/services.jpg) |
| **Service history** | **Incident** |
| ![Service page: uptime, response time percentiles, response-time chart and check log](docs/screenshots/service-history.jpg) | ![Incident opened automatically, with alert acknowledgement, triage and timeline](docs/screenshots/incident.jpg) |

![Sign-in with the status-shape legend](docs/screenshots/sign-in.jpg)

Real data from a local run: the seed services point at public test endpoints (`httpbin.org/status/503` always fails, `/delay/3` is always slow), and the monitoring engine opened the incident by itself.

## Tech stack

| Layer | Technologies |
|---|---|
| Frontend | React 19, Vite, React Router, Axios, Recharts, plain CSS with design tokens, Atkinson Hyperlegible Next (self-hosted) |
| Backend | Node.js, NestJS 12 (TypeScript, ESM), TypeORM, MySQL 8, class-validator, Helmet, Swagger |
| Testing | Vitest (backend and frontend), Supertest, React Testing Library |
| Tooling | oxlint, Prettier, Git; Docker and GitHub Actions in Phase 7 |

## Repository layout

```
production-monitoring-platform/
├── backend/            NestJS REST API (independently runnable)
├── frontend/           React + Vite SPA (independently runnable)
├── README.md
├── PROJECT_STATUS.md   phase-by-phase progress log
├── ARCHITECTURE.md     architecture and decisions
└── .gitignore
```

## Prerequisites

- Node.js 22+ (developed on 24) and npm
- MySQL 8.x running locally (any server time zone: the app runs every session in UTC, see ADR-013)

## Getting started

### 1. Database

Create two empty databases: one for development, one used only by the e2e tests (the tables are created by migrations):

```sql
CREATE DATABASE production_monitoring CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
CREATE DATABASE production_monitoring_test CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
```

### 2. Backend

```bash
cd backend
cp .env.example .env      # set DB_USERNAME / DB_PASSWORD, JWT_ACCESS_SECRET, SEED_DEFAULT_PASSWORD
npm install
npm run db:check          # verifies the MySQL credentials
npm run migration:run     # creates the tables
npm run seed              # dev users (admin@pmp.local, dev@pmp.local, oncall@pmp.local) + 6 services
npm run start:dev         # http://localhost:3000
```

### 3. Frontend

```bash
cd frontend
cp .env.example .env
npm install
npm run dev               # http://localhost:5173
```

> **MySQL connection tips**
> - If the password contains `#`, wrap it in double quotes in `.env` (`DB_PASSWORD="abc#123"`); an unquoted `#` starts a comment.
> - MySQL 8 accounts using `caching_sha2_password` fail over plain TCP with `PUBLIC_KEY_RETRIEVAL_NOT_ALLOWED`. For a local server, set `DB_SOCKET_PATH=/var/run/mysqld/mysqld.sock` to connect through the Unix socket instead.

The Vite dev server proxies `/api`, `/health` and `/ready` to the backend, so the browser talks to a single origin.

## Useful URLs (development)

| URL | Purpose |
|---|---|
| http://localhost:5173 | Web app (opens on the dashboard) |
| http://localhost:3000/health | Liveness probe |
| http://localhost:3000/ready | Readiness probe (checks MySQL) |
| http://localhost:3000/docs | Swagger / OpenAPI documentation |
| http://localhost:3000/api/v1/... | REST API (versioned) |

## Scripts

| Backend (`backend/`) | |
|---|---|
| `npm run start:dev` | Start with watch mode |
| `npm run build` / `npm run start:prod` | Compile / run compiled build |
| `npm test` | Unit tests |
| `npm run test:e2e` | End-to-end tests against `production_monitoring_test` (rebuilt from migrations on every run) |
| `npm run seed` | Development users (refuses to run when `NODE_ENV=production`; safe to re-run) |
| `npm run migration:run:prod` | Apply migrations without a `.env` file (used on Render at startup) |
| `npm run user:create-admin -- --email … --name …` | Create an admin on any database; password from `ADMIN_PASSWORD` |
| `npm run seed:demo -- --confirm` | Public demo account (must be in `DEMO_READONLY_EMAILS`) + demo services; allowed in production |
| `npm run db:reset -- --confirm <db-name>` | **Deletes all data**, re-runs migrations and the seed (development only; needs the exact database name) |
| `npm run lint` / `npm run typecheck` | Lint / type-check |
| `npm run db:check` | Check MySQL connectivity |
| `npm run migration:generate -- src/database/migrations/<Name>` | Generate a migration from entity changes |
| `npm run migration:run` / `migration:revert` / `migration:show` | Apply / roll back / list migrations |

| Frontend (`frontend/`) | |
|---|---|
| `npm run dev` | Start Vite dev server |
| `npm run build` / `npm run preview` | Production build / preview it |
| `npm test` | Component tests |
| `npm run lint` | Lint |

## Signing in

Open http://localhost:5173 and sign in as `admin@pmp.local` or `dev@pmp.local`. The password is `SEED_DEFAULT_PASSWORD` in `backend/.env`. Admins see the **Users** page; developers do not, and the API refuses them (403) either way.

Sessions use HttpOnly cookies: a 15-minute access token and a 7-day rotating refresh token. The app never stores tokens in `localStorage`. Details: [ARCHITECTURE.md](ARCHITECTURE.md#adr-008-authentication-design).

## Services

Admins register the services to watch: a name (unique per environment), an environment (Production, Staging, Development), the URL to check, and an optional description. Developers can view everything but not change it. The list shows the worst health first.

**URLs are checked for SSRF.** The server refuses URLs that point to localhost, private networks or cloud metadata, including public-looking names that resolve to them. See [ADR-009](ARCHITECTURE.md#adr-009-ssrf-protection-for-monitored-urls). `MONITOR_ALLOW_PRIVATE_TARGETS=true` lifts this for a local demo only.

Deleting a service is a soft delete (its history stays), and it is refused while the service has an unresolved incident.

## Monitoring

With the backend running, every monitored service is checked every `MONITOR_INTERVAL_SECONDS` (default 60 s):
- A slow answer (over 2 s) is **degraded**.
- 3 failures in a row make a service **unhealthy**.
- 2 successes in a row make it **healthy** again.

Each service page shows uptime, average and 95th-percentile response time, a response-time chart (24 h or 7 days) and the check log. Admins can run **Check now**. Lists refresh every 30 seconds while the tab is visible. All settings are in `backend/.env.example`; design notes are in [ADR-011](ARCHITECTURE.md#adr-011-monitoring-engine).

Running more than one backend is safe: services are claimed with a database lease, so no service is checked twice at once. Set `MONITOR_ENABLED=false` on API-only instances.

`npm run seed` also adds 24 hours of **synthetic** history to seed services that have never been checked, so charts have data on a fresh install (`SEED_HISTORY=false` to skip).

## Incidents and alerts

When a service becomes unhealthy, an incident and an alert open automatically. There is never more than one active incident per service. Anyone signed in can:
- **Acknowledge** the alert, which moves the incident to *Investigating*.
- **Add notes** and change severity.
- **Resolve** the incident, with a note.

If a service recovers before anyone has touched its incident, the incident closes itself (`INCIDENT_AUTO_RESOLVE`). While someone is investigating, recovery is only recorded and the person decides. Each incident has a full timeline. See [ADR-012](ARCHITECTURE.md#adr-012-incident-lifecycle).

## Dashboard and reports

The **dashboard** (home page) shows:
- what's wrong right now: services by health and active incidents;
- the last 24 hours or 7 days: uptime, average response time, incidents, and mean time to acknowledge and to resolve;
- incidents per day for 14 days, in your time zone;
- the slowest services and failures by service.

**Reports:** incident summary, service health, response times (including p95) and severity, for today, yesterday, the last 7 or 30 days, or a custom range. Preview in the browser, or download as CSV. CSV cells are protected against spreadsheet formula injection. See [ADR-014](ARCHITECTURE.md#adr-014-analytics-reports-and-csv).

## API examples

- Swagger UI: http://localhost:3000/docs
- Postman: import [`docs/postman/production-monitoring.postman_collection.json`](docs/postman/production-monitoring.postman_collection.json) and set the `password` variable.

## Security notes

- Secrets live only in `.env` files, which are git-ignored. Commit `.env.example` only.
- TypeORM `synchronize` is disabled; schema changes go through migrations.
- Passwords are hashed with bcrypt (cost 12); responses never include hashes.
- Login and registration are rate-limited; every other route has a global limit.
- `ALLOW_REGISTRATION` must be `false` in production. Admins create accounts and assign roles.
