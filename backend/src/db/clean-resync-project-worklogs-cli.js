/**
 * Cleans and resyncs worklog-derived data for one project.
 *
 * Usage:
 *   npm run worklogs:clean-resync-project -- --project ABC --dry-run
 *   npm run worklogs:clean-resync-project -- --project ABC --since 2026-01-01 --yes
 */
import "../config/env.js";
import { db } from "./connection.js";
import { ensureBatchTables } from "./schema/bootstrap.js";
import { runDailyBatch } from "../services/batch-runner.service.js";

function parseArgs(argv) {
  const args = {
    projectKey: "",
    since: "",
    dryRun: false,
    yes: false
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--project" || arg === "-p") {
      args.projectKey = String(argv[i + 1] ?? "").trim().toUpperCase();
      i += 1;
    } else if (arg === "--since" || arg === "--from") {
      args.since = String(argv[i + 1] ?? "").trim();
      i += 1;
    } else if (arg === "--dry-run") {
      args.dryRun = true;
    } else if (arg === "--yes" || arg === "-y") {
      args.yes = true;
    }
  }

  return args;
}

function toIso(value) {
  if (value == null || value === "") return null;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString();
}

async function loadProject(projectKey) {
  const result = await db.query(
    `
    SELECT id, project_key, started_date, created_at, last_successful_sync_at,
      jira_base_url, jira_email, jira_api_token
    FROM projects
    WHERE project_key = $1
    LIMIT 1
  `,
    [projectKey]
  );
  return result.rows[0] ?? null;
}

function resolveSinceIso(args, project) {
  const explicit = toIso(args.since);
  if (args.since && !explicit) {
    throw new Error(`Invalid --since value '${args.since}'. Use YYYY-MM-DD or an ISO timestamp.`);
  }
  if (explicit) return explicit;

  const projectStart = toIso(project.started_date);
  if (projectStart) return projectStart;

  const createdAt = toIso(project.created_at);
  if (createdAt) return createdAt;

  return new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
}

async function countProjectRows(project) {
  const auditParams = [project.project_key, `${project.project_key}-%`];
  const auditWhere = `(project_key = $1 OR UPPER(TRIM(COALESCE(issue_key, ''))) LIKE $2)`;
  const [audits, auditClassifications, unmatchedAudits, unmatchedClassifications, statuses, runs] = await Promise.all([
    db.query(`SELECT COUNT(*)::int AS count FROM worklog_audits WHERE ${auditWhere}`, auditParams),
    db.query(
      `
      SELECT classification, COUNT(*)::int AS count
      FROM worklog_audits
      WHERE ${auditWhere}
      GROUP BY classification
      ORDER BY classification
    `,
      auditParams
    ),
    db.query(`SELECT COUNT(*)::int AS count FROM worklog_audits WHERE ${auditWhere} AND developer_id IS NULL`, auditParams),
    db.query(
      `
      SELECT classification, COUNT(*)::int AS count
      FROM worklog_audits
      WHERE ${auditWhere}
        AND developer_id IS NULL
      GROUP BY classification
      ORDER BY classification
    `,
      auditParams
    ),
    db.query(`SELECT COUNT(*)::int AS count FROM developer_logs_status WHERE project_id = $1`, [project.id]),
    db.query(`SELECT COUNT(*)::int AS count FROM projects_batch_runs WHERE project_key = $1`, [project.project_key])
  ]);

  return {
    worklogAudits: Number(audits.rows[0]?.count ?? 0),
    worklogAuditClassifications: Object.fromEntries(
      auditClassifications.rows.map((row) => [row.classification ?? "UNKNOWN", Number(row.count ?? 0)])
    ),
    unmatchedWorklogAudits: Number(unmatchedAudits.rows[0]?.count ?? 0),
    unmatchedWorklogAuditClassifications: Object.fromEntries(
      unmatchedClassifications.rows.map((row) => [row.classification ?? "UNKNOWN", Number(row.count ?? 0)])
    ),
    developerLogStatuses: Number(statuses.rows[0]?.count ?? 0),
    batchRuns: Number(runs.rows[0]?.count ?? 0)
  };
}

async function cleanProjectWorklogRows(project) {
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    const statuses = await client.query(`DELETE FROM developer_logs_status WHERE project_id = $1`, [project.id]);
    const audits = await client.query(
      `
      DELETE FROM worklog_audits
      WHERE project_key = $1
        OR UPPER(TRIM(COALESCE(issue_key, ''))) LIKE $2
    `,
      [project.project_key, `${project.project_key}-%`]
    );
    const runs = await client.query(`DELETE FROM projects_batch_runs WHERE project_key = $1`, [project.project_key]);
    await client.query("COMMIT");
    return {
      worklogAudits: audits.rowCount ?? 0,
      developerLogStatuses: statuses.rowCount ?? 0,
      batchRuns: runs.rowCount ?? 0
    };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!args.projectKey) {
    throw new Error("--project is required.");
  }

  console.log("[worklogs:clean-resync-project] ensuring schema...");
  await ensureBatchTables();

  const project = await loadProject(args.projectKey);
  if (!project) {
    throw new Error(`Project '${args.projectKey}' not found.`);
  }
  if (!project.jira_base_url?.trim() || !project.jira_email?.trim() || !project.jira_api_token?.trim()) {
    throw new Error(`Project '${args.projectKey}' is missing Jira URL, email, or API token.`);
  }

  const sinceIso = resolveSinceIso(args, project);
  const before = await countProjectRows(project);
  console.log(`[worklogs:clean-resync-project] project=${project.project_key}`);
  console.log(`[worklogs:clean-resync-project] since=${sinceIso}`);
  console.log("[worklogs:clean-resync-project] rows that would be deleted:", before);

  if (args.dryRun) {
    console.log("[worklogs:clean-resync-project] dry run only; no rows deleted and no sync started");
    return;
  }

  if (!args.yes) {
    throw new Error("Refusing to delete/resync without --yes. Re-run with --dry-run first, then --yes.");
  }

  const deleted = await cleanProjectWorklogRows(project);
  console.log("[worklogs:clean-resync-project] deleted rows:", deleted);

  const result = await runDailyBatch(project.project_key, {
    sinceIso,
    triggeredBy: "CLEAN_RESYNC"
  });
  const completedAt = new Date().toISOString();
  const after = await countProjectRows(project);
  await db.query(
    `
    UPDATE projects
    SET last_successful_sync_at = $2, updated_at = CURRENT_TIMESTAMP
    WHERE project_key = $1
  `,
    [project.project_key, completedAt]
  );

  console.log("[worklogs:clean-resync-project] resync complete:", {
    projectKey: project.project_key,
    sinceIso,
    lastSuccessfulSyncAt: completedAt,
    result,
    rowsAfterResync: after
  });
}

main()
  .then(async () => {
    await db.end();
    process.exit(0);
  })
  .catch(async (err) => {
    console.error("[worklogs:clean-resync-project] failed:", err);
    try {
      await db.end();
    } catch {
      /* ignore */
    }
    process.exit(1);
  });
