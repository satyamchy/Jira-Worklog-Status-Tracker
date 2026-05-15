# Migrations (planned)

Today, `npm run db:migrate` runs `applySchema()` in `../schema/bootstrap.js` (idempotent DDL + backfills).

**Recommended next step:** introduce a `schema_migrations` table and numbered files, e.g.:

```
migrations/
  001_initial_schema.sql
  002_worklog_audits_indexes.sql
```

Runner pseudocode:

1. `CREATE TABLE IF NOT EXISTS schema_migrations (id TEXT PRIMARY KEY, applied_at TIMESTAMPTZ DEFAULT now())`
2. For each file in lexical order, if id not in table, run file in a transaction, then insert id.

Keep **bootstrap** for one release cycle by having migration `001` call the same SQL, then delete duplicate logic from `bootstrap.js` once stable.