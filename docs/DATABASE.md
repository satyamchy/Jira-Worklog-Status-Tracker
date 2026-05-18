# Database documentation

PostgreSQL is accessed via **`pg`**. Schema creation and one-time alignment live in **`backend/src/db/schema/bootstrap.js`** and are applied with **`npm run db:migrate`** (not on every app startup).

## Entity relationships (simplified)

```text
users 1───* developers *───1 projects
                    │
                    └── developer_logs_status (per day)
projects 1───* projects_batch_runs
worklog_audits (optional run_id → batch run)
```

## Important tables

### `users`

App login identity: email, optional `password_hash`, `role` (`admin` | `developer`), `status`, `employee_id`, etc.

### `projects`

Jira project configuration: `project_key` (uppercase), display name, `manager_name`, Jira URL/email/token, `last_successful_sync_at`, etc.

### `developers`

Links a person to a project (`project_id`, `user_id`), Jira `jira_account_id`, optional legacy `manager_name`, `status`.

### `projects_batch_runs`

One row per batch execution: `project_key`, timestamps, counts, `since_cursor`, `status`, `error_message`.

### `worklog_audits`

**Primary audit table** for classification results.

| Column | Notes |
|--------|--------|
| `(worklog_id, audit_date)` | Unique — one audit snapshot per calendar audit day per Jira worklog. |
| `classification` | `VALID`, `SUSPICIOUS`, `NO_COMMENT`, `LLM_ERROR`, … |
| `reason`, `flags` | Human + machine tags (`flags` stored as JSONB array). |
| `started` | Worklog start timestamp from Jira (text/ISO). |
| `time_spent_seconds` | This worklog’s logged time. |
| `issue_priority` | Jira priority name. |
| `issue_created_at`, `issue_updated_at` | Issue timestamps (timestamptz). |
| `issue_expected_time_seconds` | Original estimate (`timeoriginalestimate`). |
| `issue_actual_time_spent_seconds` | Total time spent on issue (`timespent`). |
| `issue_remaining_estimate_seconds` | Remaining estimate (`timeestimate`). |
| `project_key` | Denormalized for filtering without joins. |

**Indexes** (created in bootstrap): `(author_account_id, audit_date)`, `(project_key, audit_date)`.

### `developer_logs_status`

Per **developer** + **project** + **log_date**: `has_logged`, `reminder_email_status`, totals, `overall_status`.

note SKIPPED = missing log but email not sent (disabled, no address, or per-developer opt-out).
> There is no separate physical “missing_logs” table — missing logs are derived from `developer_logs_status` (and UI calls them “missing logs”).

## Migration commands

```bash
cd backend
npm run db:migrate
```

## Seeding

Bootstrap admin: if no user has `role = 'admin'`, one is inserted using `BOOTSTRAP_ADMIN_*` env vars.

## Developer ↔ Jira worklog matching

Batch sync matches roster rows to fetched worklogs in this order:

1. `developers.jira_account_id` = Jira worklog `author.accountId`  
2. Normalized `users.name` / `developers.name` = Jira worklog author display name  

Results are stored in `developer_logs_status.has_logged`. See [JIRA.md](./JIRA.md).

## Audit history strategy

- **Worklog-level**: append-only logical model via upsert on `(worklog_id, audit_date)` so re-runs the same day refresh classification and metadata.  
- **Operational**: `projects_batch_runs` records batch-level success/failure.
