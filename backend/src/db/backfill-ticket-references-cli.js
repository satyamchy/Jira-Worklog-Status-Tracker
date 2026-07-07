/**
 * Backfills minimal Jira ticket references for existing worklog audit rows.
 *
 * Usage:
 *   npm run worklogs:backfill-ticket-refs -- --project ABC --limit 500
 *   npm run worklogs:backfill-ticket-refs -- --dry-run
 */
import "../config/env.js";
import { db } from "./connection.js";
import { ensureBatchTables } from "./schema/bootstrap.js";
import { buildJiraCredentials, fetchIssueDetail } from "../services/jira.service.js";

function parseArgs(argv) {
  const args = {
    projectKey: "",
    limit: 500,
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

async function loadProjectCredentials(projectKey) {
  const result = await db.query(
    `
    SELECT project_key, jira_base_url, jira_email, jira_api_token
    FROM projects
    WHERE project_key = $1
    LIMIT 1
  `,
    [projectKey]
  );
  const row = result.rows[0];
  if (!row) {
    throw new Error(`Project '${projectKey}' not found.`);
  }
  return buildJiraCredentials(row.jira_base_url, row.jira_email, row.jira_api_token);
}

async function loadBackfillTargets({ projectKey, limit }) {
  const params = [];
  const conditions = [
    "COALESCE(NULLIF(TRIM(wa.issue_id), ''), NULLIF(TRIM(wa.issue_key), '')) IS NOT NULL",
    "(wa.ticket_url IS NULL OR TRIM(wa.ticket_url) = '')"
  ];
  if (projectKey) {
    params.push(projectKey);
    conditions.push(`wa.project_key = $${params.length}`);
  }
  params.push(limit);

  const result = await db.query(
    `
    SELECT wa.project_key, wa.issue_id, wa.issue_key, COUNT(*)::int AS row_count
    FROM worklog_audits wa
    WHERE ${conditions.join(" AND ")}
    GROUP BY wa.project_key, wa.issue_id, wa.issue_key
    ORDER BY wa.project_key ASC, MAX(wa.audit_date) DESC NULLS LAST, MAX(wa.created_at) DESC NULLS LAST
    LIMIT $${params.length}
  `,
    params
  );

  return result.rows;
}

async function updateAuditRows(target, ticket) {
  const projectKey = target.project_key;
  const issueId = target.issue_id?.trim() || "";
  const issueKey = target.issue_key?.trim() || "";
  const matchColumn = issueId ? "issue_id" : "issue_key";
  const matchValue = issueId || issueKey;

  const result = await db.query(
    `
    UPDATE worklog_audits
    SET
      parent_issue_id = $1,
      parent_issue_key = $2,
      parent_summary = $3,
      ticket_url = $4
    WHERE project_key = $5
      AND ${matchColumn} = $6
  `,
    [
      ticket.parentIssueId ?? null,
      ticket.parentIssueKey ?? null,
      ticket.parentSummary ?? null,
      ticket.ticketUrl ?? null,
      projectKey,
      matchValue
    ]
  );

  return result.rowCount ?? 0;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  console.log("[worklogs:backfill-ticket-refs] ensuring schema...");
  await ensureBatchTables();

  const targets = await loadBackfillTargets(args);
  console.log(`[worklogs:backfill-ticket-refs] found ${targets.length} issue target(s)`);
  if (args.dryRun) {
    for (const target of targets) {
      console.log(
        `[dry-run] ${target.project_key} ${target.issue_key || target.issue_id} (${target.row_count} audit row(s))`
      );
    }
    return;
  }

  const credsByProject = new Map();
  let updatedRows = 0;
  let failedTargets = 0;

  for (const target of targets) {
    const projectKey = target.project_key?.trim().toUpperCase();
    const issueRef = target.issue_id?.trim() || target.issue_key?.trim();
    if (!projectKey || !issueRef) continue;

    try {
      if (!credsByProject.has(projectKey)) {
        credsByProject.set(projectKey, await loadProjectCredentials(projectKey));
      }
      const ticket = await fetchIssueDetail(issueRef, credsByProject.get(projectKey));
      const rowCount = await updateAuditRows(target, ticket);
      updatedRows += rowCount;
      console.log(
        `[updated] ${projectKey} ${ticket.issueKey || issueRef}: ${rowCount} audit row(s), parent=${ticket.parentIssueKey ?? "-"}`
      );
    } catch (error) {
      failedTargets += 1;
      const message = error instanceof Error ? error.message : String(error);
      console.error(`[failed] ${projectKey} ${issueRef}: ${message}`);
    }
  }

  console.log(
    `[worklogs:backfill-ticket-refs] done: ${updatedRows} audit row(s) updated, ${failedTargets} issue target(s) failed`
  );
}

main()
  .then(async () => {
    await db.end();
    process.exit(0);
  })
  .catch(async (err) => {
    console.error("[worklogs:backfill-ticket-refs] failed:", err);
    try {
      await db.end();
    } catch {
      /* ignore */
    }
    process.exit(1);
  });
