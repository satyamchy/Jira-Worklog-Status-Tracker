# System architecture

## 1. System overview

### Purpose

The Jira Worklog Performance Tracker helps organizations **enforce healthy logging habits**: worklogs are fetched from Jira, **classified** (rules + optional LLM), stored as **audit records**, and correlated with **roster / missing-log** state. Managers use a web UI for dashboards, filters, and drill-downs.

### Problem addressed

- Silent or **empty worklog comments**.  
- **Suspicious** or generic descriptions.  
- Engineers who **forget to log** time on a given day.  
- Lack of a **central audit trail** tied to Jira issue and worklog identity.

### Primary workflow

```text
Jira (issues + worklogs)
        │
        ▼
  Daily batch / sync API
        │
        ├──► Classify each worklog (heuristics ± LLM)
        │
        ├──► INSERT/UPDATE worklog_audits (per worklog + audit_date)
        │
        ├──► INSERT developer_logs_status (per developer + day + project)
        │
        └──► Optional reminder emails (SES)
        │
        ▼
  REST API  ──►  React UI (dashboard, suspicious, missing logs)
```

---

## 2. Core modules

| Module | Location | Responsibility |
|--------|----------|------------------|
| **Authentication** | `routes/auth.routes.js`, `middleware/auth.js` | Login, JWT issue, `Bearer` validation, role checks. |
| **Developer management** | `routes/engineers.routes.js` | Paginated roster; admin-only mutations. |
| **Project management** | `routes/projects.routes.js` | Projects CRUD, per-project Jira credentials, create developer on project. |
| **Jira sync engine** | `services/jira.service.js`, `routes/runs.routes.js` | Fetch issues/worklogs; `POST /runs/sync-project` runs batch. |
| **Worklog fetching** | `fetchProjectWorklogsSince`, `fetchAllProjectIssuesSince`, `fetchIssueWorklogsAll` | Paginated issue search + full worklogs per issue; window from `last_successful_sync_at`. |
| **Classification engine** | `services/batch-runner.service.js` | `classifyEachWorklog` → statuses: `VALID`, `SUSPICIOUS`, `NO_COMMENT`, `LLM_ERROR`. |
| **AI / LLM** | `services/langchain-llm.service.js`, `config/llm.js` | Optional deeper classification when enabled. |
| **Missing logs** | `routes/notifications.routes.js` (`/missing-logs*`) | Lists `developer_logs_status`; activity grid for a developer. |
| **Suspicious / audits UI** | Same router (`/worklogs*`) | Lists and drills into `worklog_audits`. |
| **Dashboard analytics** | `routes/dashboard.routes.js`, `services/dashboard-metrics.service.js` | Aggregated metrics + chart payloads. |
| **Notifications** | `services/email.service.js` | SES transport for reminders. |
| **Audit logs** | `worklog_audits` table | Immutable-ish logical key `(worklog_id, audit_date)` with upsert on re-run. |

---

## 3. Workflow documentation (detailed)

### Jira → fetch

- Batch resolves `projectKey`, loads **Jira credentials** from `projects` row.  
- Issues are queried with JQL (`updated` window) and fields: summary, description, worklog, timespent, estimates, priority, created, updated.  
- Each issue’s worklogs are flattened into **worklog rows** including issue-level fields (priority, `createdAt`, estimates, etc.).

### Fetch → classification

- For each worklog: `classifyEachWorklog` inspects comment length / emptiness; may call LLM.  
- Output: `status` (classification), `reason`, `flags[]`.

### Classification → audit storage

- `saveWorklogAudit` writes to `worklog_audits` including issue metadata columns for reporting.  
- `ON CONFLICT (worklog_id, audit_date) DO UPDATE` refreshes classification and metadata if the batch re-runs the same day.

### Batch → developer status

- `insertDeveloperLogsStatusRecords` records per-developer **has_logged**, reminder email disposition, aggregates, and `overall_status` (merged view uses other services for dashboard).

### Dashboard / notifications

- Dashboard metrics query projects, developers, `developer_logs_status`, and `worklog_audits` for charts.  
- Missing and suspicious pages consume `/notifications/*` endpoints.

---

## 4. Cron jobs and schedulers

- **`scheduler.js`** exists but may be **commented out** in `server.js`. When enabled, `DAILY_BATCH_CRON` (default `0 19 * * *`) could trigger sync per project.  
- **Operational pattern today**: manual or external cron calling **`POST /api/v1/runs/sync-project`** with `projectKey`.

---

## 5. AI / LLM documentation

- **Prompt strategy**: see `langchain-llm.service.js` — JSON-only category + short reason.  
- **Fallback**: if LLM disabled, long comments default to `VALID` with `llm_skipped` flag; LLM failures → `LLM_ERROR`.  
- **Heuristic priority**: empty → `NO_COMMENT`; very short → `SUSPICIOUS`.

---

## 6. Frontend architecture

- **Routing**: `frontend/src/App.tsx` — public `/login`, protected routes under `RequireAuth` + `AppLayout`.  
- **State**: local `useState` + `useAsync` for server data; token in `localStorage` via `authService`.  
- **Charts**: `PerformanceCharts.tsx` fed by dashboard metrics API.  
- **Suspicious logs**: `SuspiciousLogsPage.tsx` + `WorklogAuditDetailModal.tsx` for list + drill-down.

---

## 7. Security and best practices

- **Secrets**: never commit `.env`; use `backend/.env.example` as a template.  
- **Jira tokens**: prefer **per-project** storage in DB over shared env in multi-tenant setups.  
- **Roles**: `authorize(["admin"])` on destructive / sync routes; read-heavy routes often allow `admin` + `developer`.  
- **Production**: rotate `JWT_SECRET`, use TLS, run `db:migrate` in CI, restrict `/jira/todayissues`-style debug routes or protect with auth if exposed.
