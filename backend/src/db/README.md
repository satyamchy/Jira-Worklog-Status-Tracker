# Database layout

| Path | Role |
|------|------|
| `connection.js` | `pg` pool singleton (`DATABASE_URL`). |
| `schema/bootstrap.js` | Idempotent DDL, legacy renames, backfills, indexes, bootstrap admin. **Run via migrate only** for normal deployments. |
| `migrate-cli.js` | `npm run db:migrate` entrypoint. |
| `migrations/` | Placeholder for versioned SQL/JS migrations (see `migrations/README.md`). |

## Runtime vs migrate

- **App startup** (`server.js`): only `logDatabaseStatus()` → `SELECT 1` + list tables. No `ALTER TABLE` / backfills.
- **Deploy / fresh DB**: run `npm run db:migrate` once (or in CI before `npm start`) so `applySchema()` creates and repairs schema.

## Future evolution

1. Move statements from `schema/bootstrap.js` into ordered files under `migrations/` (e.g. `001_users.sql`) and record applied names in `schema_migrations`.
2. Keep `applySchema()` as a thin runner over those files, or replace with `node-pg-migrate` / Prisma / Sqitch.
3. One-time data fixes belong in migrations, not in request handlers or cron jobs.
4. **Flags column**: today `worklog_audits.flags` is JSONB for forward compatibility; if you only ever store a single string, add a migration to `TEXT` and update writers.
5. **Redundant columns** (e.g. denormalized names joinable from `projects`): add a migration to drop only after all readers use joins.

## Batch jobs

`runDailyBatch` assumes tables already exist. If migrate was skipped, PostgreSQL will error on insert — run migrate first.
