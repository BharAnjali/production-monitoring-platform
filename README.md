# Production Monitoring & Incident Intelligence Platform

An internal platform for development teams to monitor the availability and response time of their services, detect incidents automatically from repeated failures, manage alerts, investigate incidents with a full timeline, and analyze reliability over time.

> Status: **Phase 1 (project setup) complete.** See [PROJECT_STATUS.md](PROJECT_STATUS.md) for progress and [ARCHITECTURE.md](ARCHITECTURE.md) for design decisions.

## Tech stack

| Layer | Technologies |
|---|---|
| Frontend | React 19, Vite, React Router, Axios, Recharts, plain CSS (design tokens) |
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
- MySQL 8.x running locally

## Getting started

### 1. Database

Create an empty database (the schema itself is created by migrations):

```sql
CREATE DATABASE production_monitoring CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
```

### 2. Backend

```bash
cd backend
cp .env.example .env      # then set DB_USERNAME / DB_PASSWORD
npm install
npm run db:check          # verifies the MySQL credentials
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
| http://localhost:5173 | Web app |
| http://localhost:3000/health | Liveness probe |
| http://localhost:3000/ready | Readiness probe (checks MySQL) |
| http://localhost:3000/docs | Swagger / OpenAPI documentation |
| http://localhost:3000/api/v1/... | REST API (versioned) |

## Scripts

| Backend (`backend/`) | |
|---|---|
| `npm run start:dev` | Start with watch mode |
| `npm run build` / `npm run start:prod` | Compile / run compiled build |
| `npm test` / `npm run test:e2e` | Unit tests / end-to-end tests (needs MySQL) |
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

## Security notes

- Secrets live only in `.env` files, which are git-ignored. Commit `.env.example` only.
- TypeORM `synchronize` is disabled; schema changes go through migrations.
