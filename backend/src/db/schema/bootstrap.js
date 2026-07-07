import bcrypt from "bcryptjs";
import { env } from "../../config/env.js";
import { db } from "../connection.js";

/** App login: email + optional password_hash + JWT. */
export async function ensureUsersTable() {
  await db.query(`
    CREATE TABLE IF NOT EXISTS users (
      id SERIAL PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT,
      role TEXT NOT NULL DEFAULT 'developer',
      employee_id TEXT NOT NULL DEFAULT '',
      phone TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'active',
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )
  `);
  await db.query(`
    DO $$
    BEGIN
      IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'users' AND column_name = 'passwordHash'
      ) THEN
        ALTER TABLE users RENAME COLUMN "passwordHash" TO password_hash;
      END IF;
    END $$
  `);
  await db.query(`
    ALTER TABLE users
      ADD COLUMN IF NOT EXISTS employee_id TEXT NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS phone TEXT NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'active'
  `);
  await db.query(`ALTER TABLE users ALTER COLUMN password_hash DROP NOT NULL`);
  await db.query(`
    UPDATE users SET role = 'admin' WHERE UPPER(TRIM(role)) IN ('MANAGER', 'ADMIN')
  `);
  await db.query(`
    UPDATE users SET role = 'developer' WHERE UPPER(TRIM(role)) IN ('ENGINEER', 'DEFAULT DEVELOPER')
  `);
  await db.query(`
    UPDATE users SET role = 'developer' WHERE role NOT IN ('admin', 'developer')
  `);
  await db.query(`ALTER TABLE users ALTER COLUMN role SET DEFAULT 'developer'`);
  await db.query(`
    UPDATE users SET status = 'inactive' WHERE UPPER(TRIM(status)) = 'INACTIVE'
  `);
  await db.query(`
    UPDATE users SET status = 'active' WHERE status IS NULL OR TRIM(status) = ''
      OR UPPER(TRIM(status)) = 'ACTIVE'
  `);

  const adminCount = await db.query(`SELECT COUNT(*)::int AS c FROM users WHERE role = 'admin'`);
  if ((adminCount.rows[0]?.c ?? 0) === 0) {
    const hash = await bcrypt.hash(env.BOOTSTRAP_ADMIN_PASSWORD, 10);
    const email = env.BOOTSTRAP_ADMIN_EMAIL.trim().toLowerCase();
    try {
      await db.query(
        `
        INSERT INTO users (name, email, password_hash, role, status)
        VALUES ($1, $2, $3, 'admin', 'active')
      `,
        [env.BOOTSTRAP_ADMIN_NAME, email, hash]
      );
      console.log(`[db] Seeded bootstrap admin: ${email}`);
    } catch (e) {
      if (e && typeof e === "object" && "code" in e && e.code === "23505") {
        await db.query(
          `UPDATE users SET role = 'admin', password_hash = $1, name = COALESCE(NULLIF(TRIM(name), ''), $2) WHERE LOWER(TRIM(email)) = $3`,
          [hash, env.BOOTSTRAP_ADMIN_NAME, email]
        );
        console.log(`[db] Promoted existing user to bootstrap admin: ${email}`);
      } else {
        throw e;
      }
    }
  }
}

async function backfillDevelopersUserLinks() {
  await db.query(`
    UPDATE developers d
    SET project_id = p.id, project_name = p.project_key
    FROM projects p
    WHERE d.project_id IS NULL
      AND d.project_name IS NOT NULL
      AND TRIM(d.project_name) <> ''
      AND UPPER(TRIM(d.project_name)) = p.project_key
  `);

  const { rows } = await db.query(`
    SELECT id, name, email, employee_id, status, project_id, project_name
    FROM developers
    WHERE user_id IS NULL
    ORDER BY id
  `);

  for (const row of rows) {
    const rawEmail = row.email?.trim();
    const email =
      rawEmail && rawEmail.includes("@")
        ? rawEmail.toLowerCase()
        : `developer-${row.id}@placeholder.local`;
    let userRes = await db.query(`SELECT id FROM users WHERE LOWER(TRIM(email)) = $1 LIMIT 1`, [email]);
    let userId;
    if (userRes.rows[0]) {
      userId = userRes.rows[0].id;
    } else {
      const legacy = String(row.status || "ACTIVE").toUpperCase() === "INACTIVE" ? "inactive" : "active";
      const ins = await db.query(
        `
        INSERT INTO users (name, email, password_hash, role, employee_id, status)
        VALUES ($1, $2, NULL, 'developer', $3, $4)
        RETURNING id
      `,
        [String(row.name || "Developer").trim() || "Developer", email, String(row.employee_id || "").trim(), legacy]
      );
      userId = ins.rows[0].id;
    }
    await db.query(`UPDATE developers SET user_id = $1 WHERE id = $2`, [userId, row.id]);
  }

  await db.query(`
    UPDATE developers d
    SET project_id = p.id, project_name = p.project_key
    FROM projects p
    WHERE d.project_id IS NULL
      AND d.project_name IS NOT NULL
      AND TRIM(d.project_name) <> ''
      AND UPPER(TRIM(d.project_name)) = p.project_key
  `);

  await db.query(`
    UPDATE developers d
    SET project_name = p.project_key
    FROM projects p
    WHERE d.project_id = p.id
      AND (d.project_name IS DISTINCT FROM p.project_key)
  `);
}

export async function ensureProjectsDevelopersSchema() {
  await db.query(`
    CREATE TABLE IF NOT EXISTS projects (
      id SERIAL PRIMARY KEY,
      project_key TEXT NOT NULL UNIQUE,
      project_name TEXT NOT NULL,
      description TEXT,
      manager_name TEXT NOT NULL DEFAULT '',
      started_date DATE,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      last_successful_sync_at TIMESTAMP NOT NULL DEFAULT (CURRENT_TIMESTAMP - INTERVAL '1 month'),
      CONSTRAINT projects_project_key_upper CHECK (project_key = UPPER(TRIM(project_key)))
    )
  `);
  await db.query(`
    DO $$
    BEGIN
      IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'projects' AND column_name = 'jira_key'
      ) AND NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'projects' AND column_name = 'project_key'
      ) THEN
        ALTER TABLE projects RENAME COLUMN jira_key TO project_key;
      END IF;
    END $$
  `);
  await db.query(`
    ALTER TABLE projects
      ADD COLUMN IF NOT EXISTS project_key TEXT,
      ADD COLUMN IF NOT EXISTS created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      ADD COLUMN IF NOT EXISTS name TEXT,
      ADD COLUMN IF NOT EXISTS project_name TEXT,
      ADD COLUMN IF NOT EXISTS description TEXT,
      ADD COLUMN IF NOT EXISTS manager_name TEXT NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS started_date DATE,
      ADD COLUMN IF NOT EXISTS scheduler_time TEXT NOT NULL DEFAULT '19:00',
      ADD COLUMN IF NOT EXISTS manager_count INTEGER NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS jira_base_url TEXT,
      ADD COLUMN IF NOT EXISTS jira_email TEXT,
      ADD COLUMN IF NOT EXISTS jira_api_token TEXT
  `);
  await db.query(`
    DO $$
    BEGIN
      IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'projects' AND column_name = 'last_sync'
      ) AND NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'projects' AND column_name = 'last_successful_sync_at'
      ) THEN
        ALTER TABLE projects RENAME COLUMN last_sync TO last_successful_sync_at;
      END IF;
    END $$
  `);
  await db.query(`ALTER TABLE projects ADD COLUMN IF NOT EXISTS last_successful_sync_at TIMESTAMP`);
  await db.query(`
    UPDATE projects
    SET last_successful_sync_at = COALESCE(created_at, CURRENT_TIMESTAMP) - INTERVAL '1 month'
    WHERE last_successful_sync_at IS NULL
  `);
  await db.query(`
    ALTER TABLE projects
    ALTER COLUMN last_successful_sync_at SET DEFAULT (CURRENT_TIMESTAMP - INTERVAL '1 month')
  `);
  await db.query(`
    ALTER TABLE projects
    ALTER COLUMN last_successful_sync_at SET NOT NULL
  `);
  await db.query(`DROP TABLE IF EXISTS project_sync_state`);
  await db.query(`
    UPDATE projects
    SET project_key = UPPER('KEY_' || id::text)
    WHERE project_key IS NULL OR TRIM(project_key) = ''
  `);
  await db.query(`
    UPDATE projects
    SET name = COALESCE(NULLIF(TRIM(name), ''), NULLIF(TRIM(project_name), ''))
    WHERE name IS NULL OR TRIM(name) = ''
  `);
  await db.query(`
    UPDATE projects
    SET project_name = COALESCE(
      NULLIF(TRIM(project_name), ''),
      NULLIF(TRIM(name), ''),
      project_key
    )
    WHERE project_name IS NULL OR TRIM(project_name) = ''
  `);

  await db.query(`
    CREATE TABLE IF NOT EXISTS developers (
      id SERIAL PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT,
      jira_account_id TEXT,
      project_name TEXT,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )
  `);
  await db.query(`ALTER TABLE developers ALTER COLUMN project_name DROP NOT NULL`);
  await db.query(`
    ALTER TABLE developers
      ADD COLUMN IF NOT EXISTS employee_id TEXT NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS manager_name TEXT NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'ACTIVE',
      ADD COLUMN IF NOT EXISTS productivity_score INTEGER NOT NULL DEFAULT 70,
      ADD COLUMN IF NOT EXISTS user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
      ADD COLUMN IF NOT EXISTS project_id INTEGER REFERENCES projects(id) ON DELETE CASCADE,
      ADD COLUMN IF NOT EXISTS send_email_reminders BOOLEAN NOT NULL DEFAULT true
  `);
  await db.query(`CREATE INDEX IF NOT EXISTS developers_user_id_idx ON developers(user_id)`);
  await db.query(`CREATE INDEX IF NOT EXISTS developers_project_id_idx ON developers(project_id)`);
  try {
    await db.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS developers_user_project_uidx
      ON developers(user_id, project_id)
      WHERE user_id IS NOT NULL AND project_id IS NOT NULL
    `);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.warn("[db] developers_user_project_uidx skipped:", msg);
  }

  await backfillDevelopersUserLinks();
}


export async function ensureBatchTables() {
  await db.query(`
    CREATE TABLE IF NOT EXISTS projects_batch_runs (
      id SERIAL PRIMARY KEY,
      project_key TEXT NOT NULL,
      started_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      completed_at TIMESTAMP,
      status TEXT NOT NULL DEFAULT 'RUNNING',
      triggered_by TEXT NOT NULL DEFAULT 'MANUAL',
      since_cursor TIMESTAMP,
      total_developers INTEGER NOT NULL DEFAULT 0,
      users_with_no_logs INTEGER NOT NULL DEFAULT 0,
      worklogs_processed INTEGER NOT NULL DEFAULT 0,
      error_message TEXT
    )
  `);

  await db.query(`
    CREATE TABLE IF NOT EXISTS worklog_audits (
      id SERIAL PRIMARY KEY,
      run_id INTEGER REFERENCES projects_batch_runs(id) ON DELETE SET NULL,
      project_key TEXT,
      audit_date DATE NOT NULL,
      worklog_id TEXT NOT NULL,
      issue_id TEXT,
      issue_key TEXT,
      summary TEXT,
      description TEXT,
      author_name TEXT,
      author_account_id TEXT,
      comment_text TEXT,
      started TEXT,
      time_spent_seconds INTEGER,
      classification TEXT NOT NULL,
      reason TEXT,
      flags JSONB NOT NULL DEFAULT '[]'::jsonb,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      UNIQUE (worklog_id, audit_date)
    )
  `);

  await db.query(`
    ALTER TABLE worklog_audits
      ADD COLUMN IF NOT EXISTS developer_id INTEGER REFERENCES developers(id) ON DELETE SET NULL
  `);
  await db.query(`
    ALTER TABLE worklog_audits
      ADD COLUMN IF NOT EXISTS project_name TEXT
  `);
  await db.query(`
    UPDATE worklog_audits wa
    SET project_name = COALESCE(NULLIF(TRIM(p.project_name), ''), NULLIF(TRIM(p.name), ''), p.project_key)
    FROM projects p
    WHERE UPPER(TRIM(wa.project_key)) = UPPER(TRIM(p.project_key))
      AND (wa.project_name IS NULL OR TRIM(wa.project_name) = '')
  `);
  await db.query(`
    ALTER TABLE worklog_audits
      ADD COLUMN IF NOT EXISTS issue_priority TEXT,
      ADD COLUMN IF NOT EXISTS issue_created_at TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS issue_updated_at TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS issue_expected_time_seconds INTEGER,
      ADD COLUMN IF NOT EXISTS issue_actual_time_spent_seconds INTEGER,
      ADD COLUMN IF NOT EXISTS issue_remaining_estimate_seconds INTEGER,
      ADD COLUMN IF NOT EXISTS parent_issue_id TEXT,
      ADD COLUMN IF NOT EXISTS parent_issue_key TEXT,
      ADD COLUMN IF NOT EXISTS parent_summary TEXT,
      ADD COLUMN IF NOT EXISTS ticket_url TEXT,
      ADD COLUMN IF NOT EXISTS issue_original_estimate_seconds INTEGER,
      ADD COLUMN IF NOT EXISTS issue_has_original_estimate BOOLEAN NOT NULL DEFAULT false,
      ADD COLUMN IF NOT EXISTS llm_quality_score INTEGER,
      ADD COLUMN IF NOT EXISTS llm_confidence INTEGER,
      ADD COLUMN IF NOT EXISTS llm_alignment TEXT,
      ADD COLUMN IF NOT EXISTS llm_signals JSONB NOT NULL DEFAULT '[]'::jsonb,
      ADD COLUMN IF NOT EXISTS llm_model TEXT,
      ADD COLUMN IF NOT EXISTS llm_review_hash TEXT,
      ADD COLUMN IF NOT EXISTS llm_reviewed_at TIMESTAMPTZ
  `);
  await db.query(`
    UPDATE worklog_audits
    SET issue_original_estimate_seconds = COALESCE(issue_original_estimate_seconds, issue_expected_time_seconds, 0)
    WHERE issue_original_estimate_seconds IS NULL
  `);
  await db.query(`
    UPDATE worklog_audits
    SET issue_has_original_estimate = COALESCE(issue_original_estimate_seconds, issue_expected_time_seconds, 0) > 0
    WHERE issue_has_original_estimate IS DISTINCT FROM (COALESCE(issue_original_estimate_seconds, issue_expected_time_seconds, 0) > 0)
  `);
  await db.query(`
    CREATE INDEX IF NOT EXISTS worklog_audits_llm_review_hash_idx
    ON worklog_audits (llm_review_hash)
    WHERE llm_review_hash IS NOT NULL
  `);

  await db.query(`
    CREATE TABLE IF NOT EXISTS developer_logs_status (
      id SERIAL PRIMARY KEY,
      run_id INTEGER REFERENCES projects_batch_runs(id) ON DELETE CASCADE,
      project_id INTEGER REFERENCES projects(id) ON DELETE CASCADE,
      developer_id INTEGER REFERENCES developers(id) ON DELETE CASCADE,
      jira_account_id TEXT,
      log_date DATE NOT NULL,
      has_logged BOOLEAN NOT NULL DEFAULT false,
      reminder_email_status TEXT
        CHECK (reminder_email_status IN ('NOT_REQUIRED', 'SENT', 'FAILED', 'SKIPPED')) DEFAULT 'NOT_REQUIRED',
      total_worklogs INTEGER DEFAULT 0,
      total_time_spent_seconds INTEGER DEFAULT 0,
      overall_status TEXT
        CHECK (overall_status IN ('VALID', 'SUSPICIOUS', 'NO_COMMENT', 'NO_LOG')) DEFAULT 'NO_LOG',
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(project_id, developer_id, log_date)
    )
  `);
  await db.query(`
    ALTER TABLE developer_logs_status
    DROP CONSTRAINT IF EXISTS developer_logs_status_reminder_email_status_check
  `);
  await db.query(`
    ALTER TABLE developer_logs_status
    ADD CONSTRAINT developer_logs_status_reminder_email_status_check
    CHECK (reminder_email_status IN ('NOT_REQUIRED', 'SENT', 'FAILED', 'SKIPPED'))
  `);
  await db.query(
    `CREATE INDEX IF NOT EXISTS worklog_audits_author_date_idx ON worklog_audits(author_account_id, audit_date)`
  );
  await db.query(`CREATE INDEX IF NOT EXISTS worklog_audits_project_date_idx ON worklog_audits(project_key, audit_date)`);
  await db.query(`CREATE INDEX IF NOT EXISTS worklog_audits_issue_id_idx ON worklog_audits(issue_id)`);
  await db.query(`CREATE INDEX IF NOT EXISTS worklog_audits_issue_key_idx ON worklog_audits(issue_key)`);
}

/** Run via `npm run db:migrate` (or CI) — applies schema, backfills, and indexes. Not used on normal app startup. */
export async function applySchema() {
  await ensureUsersTable();
  await ensureProjectsDevelopersSchema();
  await ensureBatchTables();
}
