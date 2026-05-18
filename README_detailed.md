# Jira Worklog Performance Tracker

A full-stack application for **tracking Jira worklogs**, **classifying worklog quality**, **surfacing missing logs**, and giving **managers and admins dashboards** with audit trails, reminders, and suspicious-worklog review.

## Project introduction

### What this is

An internal operations tool that connects to **Jira Cloud/Server (REST API)**, pulls worklogs for configured projects, runs **rule-based and optional LLM classification**, stores results in **PostgreSQL**, and exposes a **React** admin UI (dashboard, projects, developers, missing logs, suspicious logs).

### Purpose

- Ensure engineers log work with meaningful descriptions.  
- Identify **missing daily logs** and optionally email reminders.  
- Record **per-worklog audit rows** for compliance and review.  
- Aggregate **metrics and charts** for leadership.

### Core capabilities


| Area                | Description                                                                                              |
| ------------------- | -------------------------------------------------------------------------------------------------------- |
| **Authentication**  | Email + password, JWT (`Bearer` token), roles `admin` / `developer`.                                     |
| **Projects**        | CRUD projects with per-project Jira URL, email, API token, manager metadata.                             |
| **Developers**      | Roster linked to `users` and `projects`; filters and pagination.                                         |
| **Daily batch**     | Manual sync: fetch worklogs since `last_successful_sync_at`, classify, write `worklog_audits` and `developer_logs_status`. First sync backfills ~1 month. |
| **Missing logs**    | Query days without logs; per-developer 30-day activity modal.                                            |
| **Suspicious logs** | Browse `worklog_audits` with classification filters and drill-down with issue/worklog context.           |
| **Dashboard**       | DB-driven metrics and charts (optional project filter).                                                  |


### High-level architecture

```text
┌─────────────┐     HTTPS/JWT      ┌──────────────┐
│   React UI  │ ◄────────────────► │ Express API  │
└─────────────┘    /api/v1        └──────┬───────┘
                                           │
                    ┌──────────────────────┼──────────────────────┐
                    ▼                      ▼                      ▼
             ┌────────────┐         ┌────────────┐         ┌──────────┐
             │ PostgreSQL │         │ Jira REST  │         │ AWS SES  │
             │ (audits,   │         │ (issues +  │         │ (optional│
             │  roster)   │         │  worklogs) │         │  email)  │
             └────────────┘         └────────────┘         └──────────┘
```

Vite dev server proxies `/api` to the backend. See `frontend/vite.config.ts`.

---

## Tech stack

### Frontend


| Concern   | Choice                                                                                                           |
| --------- | ---------------------------------------------------------------------------------------------------------------- |
| Framework | React 18 + TypeScript                                                                                            |
| State     | Local component state, `useAsync` hook (no global store)                                                         |
| UI        | Tailwind CSS, `clsx`, Lucide icons, Recharts                                                                     |
| Routing   | React Router v6                                                                                                  |
| API       | Axios (`src/services/apiClient.ts`) — JWT attached automatically; `401` clears session and redirects to `/login` |


### Backend


| Concern           | Choice                                                                                                              |
| ----------------- | ------------------------------------------------------------------------------------------------------------------- |
| Runtime           | Node.js (ESM, `"type": "module"`)                                                                                   |
| Framework         | Express 4                                                                                                           |
| Database access   | `pg` (`Pool`) — no ORM                                                                                              |
| Auth              | `jsonwebtoken` + `bcryptjs`; middleware `authenticate` / `authorize`                                                |
| Cron / schedulers | `node-cron` present; scheduler wiring may be commented — batch is typically triggered via `POST /runs/sync-project` |
| AI / LLM          | Optional LangChain path (`ENABLE_LANGCHAIN_LLM`) via `langchain-llm.service.js` and `config/llm.js`                 |


### Database


| Concern        | Choice                                                                                                                                                                                       |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Engine         | PostgreSQL                                                                                                                                                                                   |
| ORM            | None (`pg` queries in routes/services)                                                                                                                                                       |
| Schema changes | `**npm run db:migrate**` runs `applySchema()` in `backend/src/db/schema/bootstrap.js` (idempotent DDL + backfills). App **startup** only runs a DB health check — it does not mutate schema. |


---

## Folder structure (important paths)


| Path                       | Role                                                                                                   |
| -------------------------- | ------------------------------------------------------------------------------------------------------ |
| `frontend/src/pages/`      | Route-level screens (Dashboard, Projects, Developers, Missing/Suspicious logs, Login).                 |
| `frontend/src/components/` | Reusable UI (tables, modals, badges).                                                                  |
| `frontend/src/api/`        | Typed API clients wrapping `/api/v1`.                                                                  |
| `frontend/src/services/`   | `apiClient`, `authService`.                                                                            |
| `frontend/src/charts/`     | Recharts dashboard widgets.                                                                            |
| `backend/src/routes/`      | Express routers (`/auth`, `/projects`, `/engineers`, `/dashboard`, `/notifications`, `/runs`, …).      |
| `backend/src/services/`    | Jira client, batch runner, email, dashboard metrics, etc.                                              |
| `backend/src/db/`          | `connection.js`, `migrate-cli.js`, `schema/bootstrap.js`, migration notes.                             |
| `backend/src/middleware/`  | Auth, async handler.                                                                                   |
| `backend/src/config/`      | `env.js` (Zod-validated env), LLM config.                                                              |
| `docs/`                    | Technical documentation (this README is the onboarding guide; see `docs/README.md` for the doc index). |


---

## Prerequisites

- **Node.js** 18+ (LTS recommended).  
- **npm** (or compatible client).  
- **PostgreSQL** 14+ with a database and connection string.  
- **Jira** site with REST API access and a **personal API token** (for sync).  
- Optional: **AWS SES** credentials if `ENABLE_EMAIL_NOTIFICATIONS=true`.  
- Optional: **OpenAI** (or configured provider in `config/llm.js`) if LLM classification is enabled.

---

## Environment variables

Copy `backend/.env.example` to `backend/.env` (or a repo-root `.env` — see `backend/src/config/env.js` load order).


| Variable                                        | Used for                                                                 |
| ----------------------------------------------- | ------------------------------------------------------------------------ |
| `DATABASE_URL`                                  | PostgreSQL connection string (required).                                 |
| `JWT_SECRET`                                    | Signing access tokens (required, min 10 chars).                          |
| `JWT_EXPIRES_IN`                                | Token TTL (default `1d`).                                                |
| `PORT`                                          | API port (default `4000`).                                               |
| `JIRA_BASE_URL`, `JIRA_EMAIL`, `JIRA_API_TOKEN` | Optional global Jira fallback when a project has no stored credentials.  |
| `JIRA_PROJECT_KEYS`                             | Comma-separated keys; used as default when batch `projectName` is empty. |
| `ENABLE_EMAIL_NOTIFICATIONS`                    | When `true`, missing-log reminders use SES.                              |
| `ENABLE_LANGCHAIN_LLM`                          | When `true`, long comments can be classified via LLM.                    |
| `AWS_`*, `SES_FROM_EMAIL`                       | SES email sending.                                                       |
| `OPENAI_*`                                      | LLM provider settings where applicable.                                  |
| `BOOTSTRAP_ADMIN_*`                             | First admin user seeding when no admin exists (change in production).    |


Frontend typically needs **no** `.env` for local dev if Vite proxies `/api` to the backend; production build may use `VITE_`* if you introduce explicit API base URLs. See `frontend/.env.example` for an optional template.

Full variable list and defaults: `backend/src/config/env.js`.

---

## Frontend setup

```bash
cd frontend
npm install
npm run dev
```

- **Dev server**: Vite (default `http://localhost:5173`).  
- **Production build**: `npm run build` then `npm run preview` to test the static bundle.  
- **Lint / test**: Add `eslint` / `vitest` if desired — not configured in the default `package.json`.

---

## Backend setup

```bash
cd backend
npm install
cp .env.example .env   # then edit with real values
npm run db:migrate    # apply schema + indexes (required for fresh DB)
npm run dev           # watch mode
# or
npm start             # production-style (no watch)
```

- **Database**: set `DATABASE_URL`, then run `**npm run db:migrate`** whenever schema/bootstrap logic changes or on first deploy.  
- **Seeding**: bootstrap admin is created inside `applySchema()` when no admin user exists (see `BOOTSTRAP_ADMIN_`*).

---

## Database setup (summary)

- **Schema**: defined and evolved in `backend/src/db/schema/bootstrap.js` (tables: `users`, `projects`, `developers`, `projects_batch_runs`, `worklog_audits`, `developer_logs_status`, …).  
- **Important tables**: see `docs/DATABASE.md`.  
- **Audit storage**: `worklog_audits` stores one row per `(worklog_id, audit_date)` with classification, reason, flags, Jira issue metadata, and worklog timestamps.

---

## Jira integration

1. Create a Jira API token (Atlassian account → Security → API tokens).
2. Store **base URL** (e.g. `https://your-domain.atlassian.net`), **email**, and **token** on the project in the UI (or env fallbacks).
3. **Sync**: `POST /api/v1/runs/sync-project` with JSON `{ "projectKey": "PROJ" }` (admin), or **Projects → Sync** in the UI. `runDailyBatch` calls `fetchProjectWorklogsSince` using `projects.last_successful_sync_at` as the window start (first sync backfills ~1 month).

Details: `docs/ARCHITECTURE.md`.

---

## AI / LLM worklog classification

Heuristics in `batch-runner.service.js` (`classifyEachWorklog`): empty comment → `NO_COMMENT`; very short text → `SUSPICIOUS`; if `ENABLE_LANGCHAIN_LLM` → optional LLM; failures → `LLM_ERROR`. Results persisted in `worklog_audits`.

---

## Email notifications

When enabled, missing-log reminders are sent via SES (`email.service.js`) during the batch run for developers who had no worklog in the fetched window.

---

## Running the full system locally

1. Start PostgreSQL and run `npm run db:migrate` in `backend`.
2. `cd backend && npm run dev`
3. `cd frontend && npm run dev`
4. Open the Vite URL, log in with the bootstrap admin (or your seeded user).

---

## Production deployment

- Set strong `JWT_SECRET` and production `DATABASE_URL`.  
- Run `db:migrate` in CI or once before `npm start`.  
- Serve the frontend static build behind a CDN or the same host; reverse-proxy `/api` to Express.  
- Restrict CORS / trust proxy as appropriate (`backend/src/app.js`).

---

## Common errors


| Symptom                                    | Fix                                                                  |
| ------------------------------------------ | -------------------------------------------------------------------- |
| `relation "worklog_audits" does not exist` | Run `cd backend && npm run db:migrate`.                              |
| `401` on every API call                    | Log in again; token expired or missing `Authorization` header.       |
| `403` on POST                              | User role is `developer`; admin-only routes require an `admin` user. |
| Jira 401/403                               | Check project Jira URL, email, and API token; token may be revoked.  |
| SES errors                                 | Verify region, credentials, and verified `SES_FROM_EMAIL`.           |


---

## Further reading

- **Technical depth**: `[docs/README.md](docs/README.md)` (index)  
- **Architecture & workflows**: `[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)`  
- **HTTP API**: `[docs/API.md](docs/API.md)`  
- **Database tables & columns**: `[docs/DATABASE.md](docs/DATABASE.md)`  
- **Legacy notes**: `docs/IMPLEMENTATION_LOG.md`, `docs/V1_REQUIREMENTS_BASELINE.md`

