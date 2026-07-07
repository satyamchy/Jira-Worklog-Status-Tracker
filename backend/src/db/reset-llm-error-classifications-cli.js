/**
 * Reclassifies historical LLM failure rows that were stored as SUSPICIOUS.
 *
 * Usage:
 *   npm run worklogs:reset-llm-error-flags -- --project ABC --dry-run
 *   npm run worklogs:reset-llm-error-flags -- --project ABC
 */
import "../config/env.js";
import { db } from "./connection.js";
import { ensureBatchTables } from "./schema/bootstrap.js";

function parseArgs(argv) {
  const args = {
    projectKey: "",
    limit: 25,
    dryRun: false
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--project" || arg === "-p") {
      args.projectKey = String(argv[i + 1] ?? "").trim().toUpperCase();
      i += 1;
    } else if (arg === "--limit" || arg === "-l") {
      const n = Number(argv[i + 1]);
      if (Number.isFinite(n) && n > 0) args.limit = Math.floor(n);
      i += 1;
    } else if (arg === "--dry-run") {
      args.dryRun = true;
    }
  }

  return args;
}

function buildWhereClause(projectKey) {
  const params = [];
  const conditions = [
    "classification = 'SUSPICIOUS'",
    `(
      flags @> '["llm_error"]'::jsonb
      OR LOWER(TRIM(COALESCE(reason, ''))) IN (
        'llm response parsing failed.',
        'llm review failed'
      )
    )`
  ];

  if (projectKey) {
    params.push(projectKey);
    conditions.push(`project_key = $${params.length}`);
  }

  return {
    whereClause: conditions.join(" AND "),
    params
  };
}

async function previewTargets({ projectKey, limit }) {
  const { whereClause, params } = buildWhereClause(projectKey);
  const result = await db.query(
    `
    SELECT id, project_key, audit_date, issue_key, worklog_id, reason, flags
    FROM worklog_audits
    WHERE ${whereClause}
    ORDER BY audit_date DESC NULLS LAST, id DESC
    LIMIT $${params.length + 1}
  `,
    [...params, limit]
  );
  return result.rows;
}

async function countTargets(projectKey) {
  const { whereClause, params } = buildWhereClause(projectKey);
  const result = await db.query(
    `
    SELECT COUNT(*)::int AS count
    FROM worklog_audits
    WHERE ${whereClause}
  `,
    params
  );
  return Number(result.rows[0]?.count ?? 0);
}

async function resetTargets(projectKey) {
  const { whereClause, params } = buildWhereClause(projectKey);
  const result = await db.query(
    `
    UPDATE worklog_audits
    SET classification = 'LLM_ERROR'
    WHERE ${whereClause}
  `,
    params
  );
  return result.rowCount ?? 0;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  console.log("[worklogs:reset-llm-error-flags] ensuring schema...");
  await ensureBatchTables();

  const count = await countTargets(args.projectKey);
  const scope = args.projectKey ? `project ${args.projectKey}` : "all projects";
  console.log(`[worklogs:reset-llm-error-flags] found ${count} suspicious LLM error row(s) in ${scope}`);

  const preview = await previewTargets(args);
  if (preview.length) {
    console.table(
      preview.map((row) => ({
        id: row.id,
        project: row.project_key,
        date: row.audit_date,
        issue: row.issue_key,
        worklog: row.worklog_id,
        reason: String(row.reason ?? "").slice(0, 100)
      }))
    );
  }

  if (args.dryRun) {
    console.log("[worklogs:reset-llm-error-flags] dry run only; no rows updated");
    return;
  }

  const updatedRows = await resetTargets(args.projectKey);
  console.log(`[worklogs:reset-llm-error-flags] done: ${updatedRows} row(s) updated to LLM_ERROR`);
}

main()
  .then(async () => {
    await db.end();
    process.exit(0);
  })
  .catch(async (err) => {
    console.error("[worklogs:reset-llm-error-flags] failed:", err);
    try {
      await db.end();
    } catch {
      /* ignore */
    }
    process.exit(1);
  });
