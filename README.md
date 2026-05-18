# Jira Worklog Performance Tracker

Track Jira worklogs, flag missing or low-quality logs, and review them in a React admin UI backed by PostgreSQL.

## What it does

- Sync worklogs from Jira per project  
- Classify worklogs (rules + optional LLM)  
- Record **missing logs** and **suspicious audits**  
- Dashboard metrics and filters  

## Quick start

### 1. Prerequisites

- Node.js 18+  
- PostgreSQL 14+  

### 2. Backend

```bash
cd backend
cp .env.example .env    # edit DATABASE_URL, JWT_SECRET, CORS_ORIGIN
npm install
npm run db:migrate      # once per environment
npm run dev             # http://localhost:4000
```

### 3. Frontend

```bash
cd frontend
cp .env.example .env    # edit VITE_API_* if needed
npm install
npm run dev             # http://localhost:5173
```

Log in with the bootstrap admin from `BOOTSTRAP_ADMIN_*` in backend `.env` (created on first migrate if no admin exists).

### 4. First Jira project

1. Test Jira with curl — see [docs/JIRA.md](docs/JIRA.md).  
2. In the UI: **Projects** → add project (key, URL, email, API token).  
3. **Developers** → add roster; set **Jira account ID** when you have it.  
4. In **Projects**, click **Sync** (admin) for that project — sync is **manual only**.

## Sync behavior

Each project stores **`last_successful_sync_at`** (the sync cursor in the database).

| When | What happens |
|------|----------------|
| **Project created** | Cursor is set to **one month ago** so the first sync can backfill recent history. |
| **First manual sync** | Jira is queried for issues updated since that cursor; worklogs are classified and saved to `worklog_audits` and `developer_logs_status`. |
| **After a successful sync** | Cursor is updated to **now**. |
| **Later manual syncs** | Only changes since the last cursor are fetched (incremental). |

- Sync is triggered from **Projects → Sync** or `POST /api/v1/runs/sync-project` with `{ "projectKey": "YOUR_KEY" }` (admin).  
- The Jira window always comes from **`last_successful_sync_at`** — not a hardcoded date range.  
- Issue search uses **200 issues per page** and follows Jira’s **`nextPageToken`** when more pages exist.  
- Per-issue worklogs are paginated when Jira truncates embedded worklogs on the issue payload.  
- Reminder emails are skipped during backfill runs (when syncing a wide window); incremental runs follow your email settings.
- sync runs reminder logic for each calendar day in the batch window, not only the last day.

After the first sync, **Dashboard**, **Missing Logs**, and **Suspicious Logs** show data for the backfilled period.

## Environment variables (essentials)

| Where | Variable | Purpose |
|-------|----------|---------|
| Backend | `DATABASE_URL` | PostgreSQL connection |
| Backend | `JWT_SECRET` | Auth tokens |
| Backend | `CORS_ORIGIN` | Allowed frontend origin(s), comma-separated — e.g. `http://localhost:5173` |
| Frontend | `VITE_API_BASE_URL` | Dev proxy target (backend host, no `/api`) |
| Frontend | `VITE_API_URL` | Axios base — `/api/v1` locally, or full URL in production |

Full list: `backend/.env.example`, `backend/src/config/env.js`.

## Production / Docker

- **Backend:** `npm start` after `db:migrate`. Set `CORS_ORIGIN` to your real UI URL(s).  
- **Frontend:** `npm run build` and serve `dist/`. Set `VITE_API_URL=https://your-api-host/api/v1` at **build time**.  
- Do not commit `.env` files with real secrets.

## Stack

React · Vite · Tailwind · Express · PostgreSQL (`pg`) · JWT · Jira REST · optional AWS SES / LLM

## Docs

| Doc | Topic |
|-----|--------|
| [docs/JIRA.md](docs/JIRA.md) | curl checks, worklog matching |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Modules and flows |
| [docs/API.md](docs/API.md) | HTTP API |
| [docs/DATABASE.md](docs/DATABASE.md) | Tables |

## Common issues

| Problem | Fix |
|---------|-----|
| DB errors on startup | `cd backend && npm run db:migrate` |
| CORS blocked | Add UI URL to backend `CORS_ORIGIN` |
| API 401 | Log in again |
| Everyone “missing log” | Set developer **Jira account ID** or ensure Jira author name matches roster name — see [docs/JIRA.md](docs/JIRA.md) |
| Jira works in curl, not in app | Match URL/email/token on the project row |
