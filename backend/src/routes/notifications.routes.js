import { Router } from "express";
import { z } from "zod";
import { authenticate, authorize, ROLES_ALL } from "../middleware/auth.js";
import { asyncHandler } from "../middleware/async-handler.js";
import { db } from "../services/db.js";
import {
  buildJiraCredentials,
  fetchIssueCommentsAll,
  fetchIssueDetail,
  fetchIssueWorklogsAll
} from "../services/jira.service.js";

const router = Router();

// function mapReminderRow(row) {
//   return {
//     id: row.id ?? `${row.developer_id}-${row.run_date}`,
//     developerId: row.developer_id,
//     jiraAccountId: row.jira_account_id,
//     userName: row.user_name ?? "",
//     email: row.email ?? "",
//     projectName: row.project_key ?? "",
//     runDate: row.run_date instanceof Date ? row.run_date.toISOString().slice(0, 10) : String(row.run_date).slice(0, 10),
//     emailSent: row.email_sent,
//     createdAt: row.created_at ?? null
//   };
// }

function normalizeFlags(flags) {
  if (flags == null) return [];
  if (Array.isArray(flags)) return flags.map((x) => String(x));
  if (typeof flags === "string") {
    try {
      const j = JSON.parse(flags);
      return Array.isArray(j) ? j.map((x) => String(x)) : [];
    } catch {
      return flags.trim() ? [flags] : [];
    }
  }
  if (typeof flags === "object") {
    try {
      const j = JSON.parse(JSON.stringify(flags));
      return Array.isArray(j) ? j.map((x) => String(x)) : [];
    } catch {
      return [];
    }
  }
  return [];
}

function normalizeJsonStringArray(value) {
  if (value == null) return [];
  if (Array.isArray(value)) return value.map((x) => String(x));
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value);
      return Array.isArray(parsed) ? parsed.map((x) => String(x)) : [];
    } catch {
      return value.trim() ? [value] : [];
    }
  }
  if (typeof value === "object") {
    try {
      const parsed = JSON.parse(JSON.stringify(value));
      return Array.isArray(parsed) ? parsed.map((x) => String(x)) : [];
    } catch {
      return [];
    }
  }
  return [];
}

function mapWorklogAuditRow(row) {
  const ts = (v) => {
    if (v == null || v === "") return "";
    if (v instanceof Date) return v.toISOString();
    return String(v);
  };
  return {
    id: row.id,
    auditDate: row.audit_date instanceof Date ? row.audit_date.toISOString().slice(0, 10) : String(row.audit_date).slice(0, 10),
    worklogId: row.worklog_id,
    issueId: row.issue_id,
    issueKey: row.issue_key,
    summary: row.summary,
    description: row.description,
    parentIssueId: row.parent_issue_id ?? null,
    parentIssueKey: row.parent_issue_key ?? null,
    parentSummary: row.parent_summary ?? "",
    ticketUrl: row.ticket_url ?? "",
    authorName: row.author_name,
    authorAccountId: row.author_account_id,
    commentText: row.comment_text,
    started: row.started,
    timeSpentSeconds: row.time_spent_seconds,
    classification: row.classification,
    reason: row.reason,
    flags: normalizeFlags(row.flags),
    llmQualityScore: row.llm_quality_score != null ? Number(row.llm_quality_score) : null,
    llmConfidence: row.llm_confidence != null ? Number(row.llm_confidence) : null,
    llmAlignment: row.llm_alignment ?? null,
    llmSignals: normalizeJsonStringArray(row.llm_signals),
    llmModel: row.llm_model ?? null,
    llmReviewHash: row.llm_review_hash ?? null,
    llmReviewedAt: ts(row.llm_reviewed_at),
    projectKey: row.project_key ?? "",
    projectName: row.project_name ?? row.project_key ?? "",
    issuePriority: row.issue_priority ?? "",
    issueCreatedAt: ts(row.issue_created_at),
    issueUpdatedAt: ts(row.issue_updated_at),
    issueExpectedTimeSeconds: row.issue_expected_time_seconds != null ? Number(row.issue_expected_time_seconds) : 0,
    issueActualTimeSpentSeconds: row.issue_actual_time_spent_seconds != null ? Number(row.issue_actual_time_spent_seconds) : 0,
    issueRemainingEstimateSeconds: row.issue_remaining_estimate_seconds != null ? Number(row.issue_remaining_estimate_seconds) : 0,
    issueOriginalEstimateSeconds: row.issue_original_estimate_seconds != null ? Number(row.issue_original_estimate_seconds) : 0,
    issueHasOriginalEstimate: Boolean(row.issue_has_original_estimate),
    developerId: row.developer_id != null ? String(row.developer_id) : null,
    matchedDeveloperName: row.matched_developer_name ?? "",
    createdAt:
      row.created_at instanceof Date ? row.created_at.toISOString() : row.created_at != null ? String(row.created_at) : ""
  };
}

const worklogAuditFrom = `
  FROM worklog_audits wa
  LEFT JOIN developers d ON d.id = wa.developer_id
  LEFT JOIN users u ON u.id = d.user_id
`;

function mapJiraWorklog(log) {
  return {
    worklogId: log.worklogId ?? "",
    authorName: log.author ?? "",
    authorAccountId: log.authorAccountId ?? "",
    started: log.started ?? "",
    updatedAt: log.updatedAt ?? "",
    timeSpentSeconds: Number(log.timeSpentSeconds ?? 0),
    commentText: log.comment ?? ""
  };
}

function fallbackTicketFromAudit(audit) {
  return {
    issueId: audit.issueId ?? "",
    issueKey: audit.issueKey ?? "",
    summary: audit.summary ?? "",
    description: audit.description ?? "",
    priority: audit.issuePriority ?? "",
    createdAt: audit.issueCreatedAt ?? "",
    updatedAt: audit.issueUpdatedAt ?? "",
    expectedTimeSeconds: audit.issueExpectedTimeSeconds ?? 0,
    actualTimeSpentSeconds: audit.issueActualTimeSpentSeconds ?? 0,
    remainingEstimateSeconds: audit.issueRemainingEstimateSeconds ?? 0,
    originalEstimateSeconds: audit.issueOriginalEstimateSeconds ?? audit.issueExpectedTimeSeconds ?? 0,
    hasOriginalEstimate: Boolean(audit.issueHasOriginalEstimate),
    parentIssueId: audit.parentIssueId ?? null,
    parentIssueKey: audit.parentIssueKey ?? null,
    parentSummary: audit.parentSummary ?? "",
    ticketUrl: audit.ticketUrl ?? ""
  };
}

async function loadProjectJiraCredentials(projectKey) {
  const result = await db.query(
    `
    SELECT jira_base_url, jira_email, jira_api_token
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

function mapMissingLogRow(row) {
  return {
    id: row.id ?? `${row.developer_id}-${row.run_date}`,
    runId: row.run_id,
    projectKey: row.project_key ?? "",
    runDate: row.run_date instanceof Date ? row.run_date.toISOString().slice(0, 10) : String(row.run_date).slice(0, 10),
    developerId: row.developer_id,
    jiraAccountId: row.jira_account_id,
    userName: row.user_name ?? "",
    email: row.email ?? "",
    hasLogged: row.has_logged,
    emailStatus: row.reminder_email_status ?? "NOT_REQUIRED",
    createdAt: row.created_at ?? null
  };
}

/** Per-worklog classification audit (for notifications / suspicious / missing-detail views). */
const listWorklogAudits = asyncHandler(async (req, res) => {
  const page = Math.max(1, Number(req.query.page) || 1);
  const pageSize = Math.min(100, Math.max(1, Number(req.query.pageSize) || 20));
  const offset = (page - 1) * pageSize;
  const auditDate = typeof req.query.auditDate === "string" ? req.query.auditDate.trim().slice(0, 10) : "";
  const projectKey = typeof req.query.projectKey === "string" ? req.query.projectKey.trim().toUpperCase() : "";
  const issueKey = typeof req.query.issueKey === "string" ? req.query.issueKey.trim() : "";
  const classification = typeof req.query.classification === "string" ? req.query.classification.trim() : "";
  const authorAccountId = typeof req.query.authorAccountId === "string" ? req.query.authorAccountId.trim() : "";
  const q = typeof req.query.q === "string" ? req.query.q.trim() : "";

  const conditions = [];
  const params = [];
  let i = 1;
  if (auditDate) {
    conditions.push(`wa.audit_date = $${i++}::date`);
    params.push(auditDate);
  }
  if (projectKey) {
    conditions.push(`wa.project_key = $${i++}`);
    params.push(projectKey);
  }
  if (issueKey) {
    conditions.push(`wa.issue_key ILIKE $${i++}`);
    params.push(`%${issueKey}%`);
  }
  if (classification) {
    conditions.push(`wa.classification = $${i++}`);
    params.push(classification);
  }
  if (authorAccountId) {
    conditions.push(`wa.author_account_id = $${i++}`);
    params.push(authorAccountId);
  }
  if (q) {
    conditions.push(
      `(wa.author_name ILIKE $${i} OR wa.issue_key ILIKE $${i} OR wa.summary ILIKE $${i} OR COALESCE(u.name, d.name, '') ILIKE $${i})`
    );
    params.push(`%${q}%`);
    i += 1;
  }
  const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";

  const countResult = await db.query(
    `SELECT COUNT(*)::int AS total ${worklogAuditFrom} ${where}`,
    params
  );
  const listResult = await db.query(
    `
    SELECT wa.id, wa.audit_date, wa.worklog_id, wa.issue_id, wa.issue_key, wa.summary, wa.description,
      wa.author_name, wa.author_account_id, wa.comment_text, wa.started, wa.time_spent_seconds,
      wa.classification, wa.reason, wa.flags, wa.project_key, wa.project_name,
      wa.issue_priority, wa.issue_created_at, wa.issue_updated_at,
      wa.issue_expected_time_seconds, wa.issue_actual_time_spent_seconds, wa.issue_remaining_estimate_seconds,
      wa.issue_original_estimate_seconds, wa.issue_has_original_estimate,
      wa.parent_issue_id, wa.parent_issue_key, wa.parent_summary, wa.ticket_url,
      wa.llm_quality_score, wa.llm_confidence, wa.llm_alignment, wa.llm_signals,
      wa.llm_model, wa.llm_review_hash, wa.llm_reviewed_at,
      wa.developer_id,
      COALESCE(u.name, d.name, '') AS matched_developer_name,
      wa.created_at
    ${worklogAuditFrom}
    ${where}
    ORDER BY wa.audit_date DESC, wa.created_at DESC
    LIMIT $${i} OFFSET $${i + 1}
  `,
    [...params, pageSize, offset]
  );

  res.json({
    rows: listResult.rows.map(mapWorklogAuditRow),
    total: countResult.rows[0].total,
    page,
    pageSize
  });
});

const listMissingLogs = asyncHandler(async (req, res) => {
  const page = Math.max(1, Number(req.query.page) || 1);
  const pageSize = Math.min(100, Math.max(1, Number(req.query.pageSize) || 20));
  const offset = (page - 1) * pageSize;
  const projectKey = typeof req.query.projectKey === "string" ? req.query.projectKey.trim().toUpperCase() : "";
  const fromDate = typeof req.query.fromDate === "string" ? req.query.fromDate.trim().slice(0, 10) : "";
  const toDate = typeof req.query.toDate === "string" ? req.query.toDate.trim().slice(0, 10) : "";
  const search = typeof req.query.search === "string" ? req.query.search.trim() : "";

  const conditions = [];
  const params = [];
  let i = 1;
  if (projectKey) {
    conditions.push(`p.project_key = $${i++}`);
    params.push(projectKey);
  }
  if (fromDate) {
    conditions.push(`dls.log_date >= $${i++}::date`);
    params.push(fromDate);
  }
  if (toDate) {
    conditions.push(`dls.log_date <= $${i++}::date`);
    params.push(toDate);
  }
  if (search) {
    conditions.push(
      `(COALESCE(u.name, d.name, '') ILIKE $${i++} OR COALESCE(u.email, d.email, '') ILIKE $${i++})`
    );
    params.push(`%${search}%`, `%${search}%`);
  }
  const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";

  const countResult = await db.query(
    `
    SELECT COUNT(*)::int AS total
    FROM developer_logs_status dls
    JOIN projects p ON p.id = dls.project_id
    LEFT JOIN developers d ON d.id = dls.developer_id
    LEFT JOIN users u ON u.id = d.user_id
    ${where}
  `,
    params
  );
  const listResult = await db.query(
    `
    SELECT
      dls.id,
      dls.run_id,
      p.project_key,
      dls.log_date AS run_date,
      dls.developer_id,
      dls.jira_account_id,
      COALESCE(u.name, d.name, '') AS user_name,
      COALESCE(u.email, d.email, '') AS email,
      dls.has_logged,
      dls.reminder_email_status,
      dls.created_at
    FROM developer_logs_status dls
    JOIN projects p ON p.id = dls.project_id
    LEFT JOIN developers d ON d.id = dls.developer_id
    LEFT JOIN users u ON u.id = d.user_id
    ${where}
    ORDER BY dls.log_date DESC, dls.created_at DESC
    LIMIT $${i} OFFSET $${i + 1}
  `,
    [...params, pageSize, offset]
  );

  const filterMeta = await db.query(`
    SELECT
      ARRAY(
        SELECT DISTINCT p.project_key
        FROM developer_logs_status dls
        JOIN projects p ON p.id = dls.project_id
        ORDER BY p.project_key
      ) AS project_keys,
      ARRAY(
        SELECT DISTINCT d.manager_name
        FROM developer_logs_status dls
        LEFT JOIN developers d ON d.id = dls.developer_id
        WHERE d.manager_name IS NOT NULL AND TRIM(d.manager_name) <> ''
        ORDER BY d.manager_name
      ) AS manager_names
  `);

  res.json({
    rows: listResult.rows.map(mapMissingLogRow),
    total: countResult.rows[0].total,
    page,
    pageSize,
    filters: {
      projectKeys: filterMeta.rows[0]?.project_keys ?? []
    }
  });
});

const developerActivityQuery = z.object({
  developerId: z.coerce.number().int().positive(),
  projectKey: z.string().min(1).transform((s) => s.trim().toUpperCase()),
  days: z.coerce.number().int().min(1).max(90).optional().default(30),
  fromDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  toDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  compare: z
    .union([z.literal("true"), z.literal("false"), z.boolean()])
    .optional()
    .transform((v) => v === true || v === "true")
});

/** Daily worklog / reminder status for one developer on one project (calendar / modal). */
const getDeveloperMissingActivity = asyncHandler(async (req, res) => {
  const parsed = developerActivityQuery.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ message: "Invalid query", errors: parsed.error.flatten() });
    return;
  }
  const { developerId, projectKey, days } = parsed.data;

  const proj = await db.query(`SELECT id FROM projects WHERE project_key = $1 LIMIT 1`, [projectKey]);
  if (!proj.rows[0]) {
    res.status(404).json({ message: `Project '${projectKey}' not found` });
    return;
  }
  const projectId = proj.rows[0].id;

  const dev = await db.query(
    `
    SELECT COALESCE(u.name, d.name, '') AS user_name, COALESCE(u.email, d.email, '') AS email
    FROM developers d
    LEFT JOIN users u ON u.id = d.user_id
    WHERE d.id = $1
    LIMIT 1
  `,
    [developerId]
  );
  if (!dev.rows[0]) {
    res.status(404).json({ message: "Developer not found" });
    return;
  }

  const series = await db.query(
    `
    SELECT
      (t.d)::date AS log_date,
      dls.has_logged,
      dls.reminder_email_status,
      (dls.id IS NOT NULL) AS has_record
    FROM generate_series(
      (CURRENT_DATE - (($2::int - 1) * INTERVAL '1 day'))::date,
      CURRENT_DATE::date,
      INTERVAL '1 day'
    ) AS t(d)
    LEFT JOIN developer_logs_status dls
      ON dls.log_date = (t.d)::date
      AND dls.developer_id = $1
      AND dls.project_id = $3
    ORDER BY t.d
  `,
    [developerId, days, projectId]
  );

  const rows = series.rows.map((r) => {
    const logDate = r.log_date instanceof Date ? r.log_date.toISOString().slice(0, 10) : String(r.log_date).slice(0, 10);
    const hasRecord = Boolean(r.has_record);
    const hasLogged = Boolean(r.has_logged);
    const reminder = r.reminder_email_status ?? "NOT_REQUIRED";
    let activity = "NO_DATA";
    if (hasRecord) {
      if (hasLogged) activity = "LOGGED";
      else if (reminder === "SENT") activity = "REMINDER_NO_LOG";
      else activity = "MISSING";
    }
    return {
      date: logDate,
      hasLogged,
      reminderEmailStatus: reminder,
      hasRecord,
      activity
    };
  });

  const startDate = rows[0]?.date ?? null;
  const endDate = rows[rows.length - 1]?.date ?? null;

  res.json({
    developerId,
    projectKey,
    userName: dev.rows[0].user_name ?? "",
    email: dev.rows[0].email ?? "",
    dayCount: rows.length,
    startDate,
    endDate,
    cells: rows
  });
});

function summarizeDeveloperActivity(cells) {
  const summary = {
    loggedDays: 0,
    missingDays: 0,
    reminderDays: 0,
    totalWorklogs: 0,
    totalTimeSpentSeconds: 0,
    validCount: 0,
    suspiciousCount: 0,
    noCommentCount: 0,
    llmErrorCount: 0,
    withEstimateWorklogs: 0,
    missingEstimateWorklogs: 0,
    estimateCoveragePercent: 0,
    adherenceScore: 0
  };

  for (const cell of cells) {
    if (cell.hasLogged) summary.loggedDays += 1;
    if (cell.hasRecord && !cell.hasLogged) summary.missingDays += 1;
    if (cell.reminderEmailStatus === "SENT") summary.reminderDays += 1;
    summary.totalWorklogs += cell.totalWorklogs;
    summary.totalTimeSpentSeconds += cell.totalTimeSpentSeconds;
    summary.validCount += cell.validCount;
    summary.suspiciousCount += cell.suspiciousCount;
    summary.noCommentCount += cell.noCommentCount;
    summary.llmErrorCount += cell.llmErrorCount;
    summary.withEstimateWorklogs += cell.withEstimateWorklogs;
    summary.missingEstimateWorklogs += cell.missingEstimateWorklogs;
  }

  const estimateTotal = summary.withEstimateWorklogs + summary.missingEstimateWorklogs;
  summary.estimateCoveragePercent = estimateTotal > 0 ? Math.round((summary.withEstimateWorklogs / estimateTotal) * 100) : 0;
  summary.adherenceScore = calculateAdherenceScore(summary, cells.length);
  return summary;
}

function calculateAdherenceScore(summary, dayCount) {
  const days = Math.max(1, dayCount);
  const worklogs = Math.max(1, summary.totalWorklogs);
  const missingRate = summary.missingDays / days;
  const reminderRate = summary.reminderDays / days;
  const suspiciousRate = summary.suspiciousCount / worklogs;
  const noCommentRate = summary.noCommentCount / worklogs;
  const llmErrorRate = summary.llmErrorCount / worklogs;
  const estimateTotal = summary.withEstimateWorklogs + summary.missingEstimateWorklogs;
  const missingEstimateRate = estimateTotal > 0 ? summary.missingEstimateWorklogs / estimateTotal : 0;
  const score =
    100 -
    missingRate * 35 -
    suspiciousRate * 25 -
    noCommentRate * 15 -
    missingEstimateRate * 15 -
    reminderRate * 10 -
    llmErrorRate * 5;
  return Math.max(0, Math.min(100, Math.round(score)));
}

function summarizeDelta(current, previous) {
  if (!previous) return null;
  return {
    adherenceScore: current.adherenceScore - previous.adherenceScore,
    loggedDays: current.loggedDays - previous.loggedDays,
    missingDays: current.missingDays - previous.missingDays,
    reminderDays: current.reminderDays - previous.reminderDays,
    totalWorklogs: current.totalWorklogs - previous.totalWorklogs,
    totalTimeSpentSeconds: current.totalTimeSpentSeconds - previous.totalTimeSpentSeconds,
    validCount: current.validCount - previous.validCount,
    suspiciousCount: current.suspiciousCount - previous.suspiciousCount,
    noCommentCount: current.noCommentCount - previous.noCommentCount,
    missingEstimateWorklogs: current.missingEstimateWorklogs - previous.missingEstimateWorklogs,
    estimateCoveragePercent: current.estimateCoveragePercent - previous.estimateCoveragePercent
  };
}

function buildReviewSignals(delta) {
  if (!delta) return [];
  const signals = [];
  if (delta.missingDays < 0) signals.push("missing_logs_reduced");
  if (delta.missingDays > 0) signals.push("missing_logs_increased");
  if (delta.suspiciousCount < 0) signals.push("suspicious_logs_reduced");
  if (delta.suspiciousCount > 0) signals.push("suspicious_logs_increased");
  if (delta.noCommentCount < 0) signals.push("no_comment_logs_reduced");
  if (delta.noCommentCount > 0) signals.push("no_comment_logs_increased");
  if (delta.missingEstimateWorklogs < 0) signals.push("missing_estimates_reduced");
  if (delta.missingEstimateWorklogs > 0) signals.push("missing_estimates_increased");
  if (delta.estimateCoveragePercent > 0) signals.push("estimate_coverage_improved");
  if (delta.estimateCoveragePercent < 0) signals.push("estimate_coverage_declined");
  if (delta.reminderDays < 0) signals.push("reminder_dependency_reduced");
  if (delta.reminderDays > 0) signals.push("reminder_dependency_increased");
  if (delta.validCount > 0) signals.push("valid_logs_increased");
  return signals;
}

function trendFromDelta(delta) {
  if (!delta) return "STABLE";
  if (delta.adherenceScore >= 5) return "IMPROVING";
  if (delta.adherenceScore <= -5) return "DECLINING";
  return "STABLE";
}

function activityFromStatus({ hasRecord, hasLogged, reminderEmailStatus, worstClassification }) {
  if (!hasRecord) return "NO_DATA";
  if (!hasLogged) return reminderEmailStatus === "SENT" ? "REMINDER_NO_LOG" : "MISSING";
  if (worstClassification === "SUSPICIOUS") return "SUSPICIOUS";
  if (worstClassification === "NO_COMMENT") return "NO_COMMENT";
  if (worstClassification === "LLM_ERROR") return "LLM_ERROR";
  return "LOGGED";
}

function parseDateOnly(value) {
  const d = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(d.getTime())) return null;
  return d;
}

function formatDateOnly(d) {
  return d.toISOString().slice(0, 10);
}

function addDays(date, days) {
  const d = new Date(date.getTime());
  d.setUTCDate(d.getUTCDate() + days);
  return d;
}

function inclusiveDayCount(start, end) {
  return Math.floor((end.getTime() - start.getTime()) / (24 * 60 * 60 * 1000)) + 1;
}

async function loadDeveloperActivityCells({ developerId, projectKey, projectId, startDate, endDate }) {
  const result = await db.query(
    `
    WITH days AS (
      SELECT gs::date AS d
      FROM generate_series($2::date, $3::date, INTERVAL '1 day') AS gs
    ),
    audit AS (
      SELECT
        audit_date,
        COUNT(*)::int AS audit_worklogs,
        COALESCE(SUM(time_spent_seconds), 0)::int AS audit_time_spent_seconds,
        COUNT(*) FILTER (WHERE classification = 'VALID')::int AS valid_count,
        COUNT(*) FILTER (WHERE classification = 'SUSPICIOUS')::int AS suspicious_count,
        COUNT(*) FILTER (WHERE classification = 'NO_COMMENT')::int AS no_comment_count,
        COUNT(*) FILTER (WHERE classification = 'LLM_ERROR')::int AS llm_error_count,
        COUNT(*) FILTER (WHERE COALESCE(issue_has_original_estimate, false))::int AS with_estimate_worklogs,
        COUNT(*) FILTER (WHERE NOT COALESCE(issue_has_original_estimate, false))::int AS missing_estimate_worklogs,
        jsonb_agg(
          jsonb_build_object(
            'id', id,
            'worklogId', worklog_id,
            'issueKey', issue_key,
            'summary', COALESCE(summary, ''),
            'started', COALESCE(started, ''),
            'timeSpentSeconds', COALESCE(time_spent_seconds, 0),
            'classification', classification,
            'reason', COALESCE(reason, ''),
            'flags', COALESCE(flags, '[]'::jsonb),
            'llmQualityScore', llm_quality_score,
            'llmConfidence', llm_confidence,
            'llmAlignment', llm_alignment,
            'llmSignals', COALESCE(llm_signals, '[]'::jsonb),
            'llmModel', llm_model,
            'llmReviewedAt', llm_reviewed_at,
            'commentText', COALESCE(comment_text, ''),
            'hasOriginalEstimate', COALESCE(issue_has_original_estimate, false),
            'originalEstimateSeconds', COALESCE(issue_original_estimate_seconds, issue_expected_time_seconds, 0)
          )
          ORDER BY started DESC NULLS LAST, created_at DESC
        ) AS worklogs,
        CASE
          WHEN bool_or(classification = 'LLM_ERROR') THEN 'LLM_ERROR'
          WHEN bool_or(classification = 'SUSPICIOUS') THEN 'SUSPICIOUS'
          WHEN bool_or(classification = 'NO_COMMENT') THEN 'NO_COMMENT'
          WHEN bool_or(classification = 'VALID') THEN 'VALID'
          ELSE 'NONE'
        END AS worst_classification
      FROM worklog_audits
      WHERE developer_id = $1
        AND project_key = $4
        AND audit_date BETWEEN $2::date AND $3::date
      GROUP BY audit_date
    )
    SELECT
      days.d::text AS date,
      COALESCE(dls.has_logged, audit.audit_worklogs > 0, false) AS has_logged,
      COALESCE(dls.reminder_email_status, 'NOT_REQUIRED') AS reminder_email_status,
      COALESCE(dls.total_worklogs, audit.audit_worklogs, 0)::int AS total_worklogs,
      COALESCE(dls.total_time_spent_seconds, audit.audit_time_spent_seconds, 0)::int AS total_time_spent_seconds,
      COALESCE(dls.overall_status, CASE WHEN audit.audit_worklogs > 0 THEN audit.worst_classification ELSE 'NO_LOG' END, 'NO_LOG') AS overall_status,
      (dls.id IS NOT NULL OR audit.audit_worklogs > 0) AS has_record,
      COALESCE(audit.worst_classification, 'NONE') AS worst_classification,
      COALESCE(audit.valid_count, 0)::int AS valid_count,
      COALESCE(audit.suspicious_count, 0)::int AS suspicious_count,
      COALESCE(audit.no_comment_count, 0)::int AS no_comment_count,
      COALESCE(audit.llm_error_count, 0)::int AS llm_error_count,
      COALESCE(audit.with_estimate_worklogs, 0)::int AS with_estimate_worklogs,
      COALESCE(audit.missing_estimate_worklogs, 0)::int AS missing_estimate_worklogs,
      COALESCE(audit.worklogs, '[]'::jsonb) AS worklogs
    FROM days
    LEFT JOIN developer_logs_status dls
      ON dls.log_date = days.d
      AND dls.developer_id = $1
      AND dls.project_id = $5
    LEFT JOIN audit ON audit.audit_date = days.d
    ORDER BY days.d ASC
  `,
    [developerId, startDate, endDate, projectKey, projectId]
  );

  return result.rows.map((r) => {
    const withEstimateWorklogs = Number(r.with_estimate_worklogs ?? 0);
    const missingEstimateWorklogs = Number(r.missing_estimate_worklogs ?? 0);
    const estimateTotal = withEstimateWorklogs + missingEstimateWorklogs;
    const hasRecord = Boolean(r.has_record);
    const hasLogged = Boolean(r.has_logged);
    const reminderEmailStatus = r.reminder_email_status ?? "NOT_REQUIRED";
    const worstClassification = r.worst_classification ?? "NONE";
    return {
      date: r.date,
      hasRecord,
      hasLogged,
      reminderEmailStatus,
      totalWorklogs: Number(r.total_worklogs ?? 0),
      totalTimeSpentSeconds: Number(r.total_time_spent_seconds ?? 0),
      overallStatus: r.overall_status ?? "NO_LOG",
      worstClassification,
      validCount: Number(r.valid_count ?? 0),
      suspiciousCount: Number(r.suspicious_count ?? 0),
      noCommentCount: Number(r.no_comment_count ?? 0),
      llmErrorCount: Number(r.llm_error_count ?? 0),
      withEstimateWorklogs,
      missingEstimateWorklogs,
      estimateCoveragePercent: estimateTotal > 0 ? Math.round((withEstimateWorklogs / estimateTotal) * 100) : 0,
      worklogs: Array.isArray(r.worklogs) ? r.worklogs : [],
      activity: activityFromStatus({ hasRecord, hasLogged, reminderEmailStatus, worstClassification })
    };
  });
}

const getDeveloperActivity = asyncHandler(async (req, res) => {
  const parsed = developerActivityQuery.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ message: "Invalid query", errors: parsed.error.flatten() });
    return;
  }
  const { developerId, projectKey, days, fromDate, toDate, compare } = parsed.data;

  const meta = await db.query(
    `
    SELECT
      p.id AS project_id,
      p.project_key,
      COALESCE(NULLIF(TRIM(p.project_name), ''), NULLIF(TRIM(p.name), ''), p.project_key) AS project_name,
      d.id AS developer_id,
      COALESCE(u.name, d.name, '') AS user_name,
      COALESCE(u.email, d.email, '') AS email,
      d.jira_account_id
    FROM projects p
    LEFT JOIN developers d ON d.project_id = p.id AND d.id = $2
    LEFT JOIN users u ON u.id = d.user_id
    WHERE p.project_key = $1
    LIMIT 1
  `,
    [projectKey, developerId]
  );
  const row = meta.rows[0];
  if (!row) {
    res.status(404).json({ message: `Project '${projectKey}' not found` });
    return;
  }
  if (row.developer_id == null) {
    res.status(404).json({ message: "Developer not found for this project" });
    return;
  }

  let startDate;
  let endDate;
  if (fromDate || toDate) {
    if (!fromDate || !toDate) {
      res.status(400).json({ message: "Both fromDate and toDate are required for date range filtering." });
      return;
    }
    const start = parseDateOnly(fromDate);
    const end = parseDateOnly(toDate);
    if (!start || !end || start.getTime() > end.getTime()) {
      res.status(400).json({ message: "Invalid date range." });
      return;
    }
    startDate = fromDate;
    endDate = toDate;
  } else {
    const end = new Date();
    const start = addDays(end, -(days - 1));
    startDate = formatDateOnly(start);
    endDate = formatDateOnly(end);
  }

  const cells = await loadDeveloperActivityCells({
    developerId,
    projectKey,
    projectId: row.project_id,
    startDate,
    endDate
  });
  const summary = summarizeDeveloperActivity(cells);
  let comparisonSummary = null;
  let delta = null;
  let reviewSignals = [];
  let trend = "STABLE";
  let comparisonRange = null;

  if (compare) {
    const start = parseDateOnly(startDate);
    const end = parseDateOnly(endDate);
    const length = inclusiveDayCount(start, end);
    const comparisonEnd = addDays(start, -1);
    const comparisonStart = addDays(comparisonEnd, -(length - 1));
    comparisonRange = {
      startDate: formatDateOnly(comparisonStart),
      endDate: formatDateOnly(comparisonEnd)
    };
    const comparisonCells = await loadDeveloperActivityCells({
      developerId,
      projectKey,
      projectId: row.project_id,
      startDate: comparisonRange.startDate,
      endDate: comparisonRange.endDate
    });
    comparisonSummary = summarizeDeveloperActivity(comparisonCells);
    delta = summarizeDelta(summary, comparisonSummary);
    reviewSignals = buildReviewSignals(delta);
    trend = trendFromDelta(delta);
  }

  res.json({
    developerId,
    projectKey,
    projectName: row.project_name ?? projectKey,
    userName: row.user_name ?? "",
    email: row.email ?? "",
    jiraAccountId: row.jira_account_id ?? "",
    dayCount: cells.length,
    startDate: cells[0]?.date ?? null,
    endDate: cells[cells.length - 1]?.date ?? null,
    summary,
    adherenceScore: summary.adherenceScore,
    comparisonSummary,
    comparisonAdherenceScore: comparisonSummary?.adherenceScore ?? null,
    comparisonRange,
    delta,
    trend,
    reviewSignals,
    cells
  });
});

const worklogDetailQuery = z.object({
  id: z.coerce.number().int().positive()
});

const getWorklogAuditDetail = asyncHandler(async (req, res) => {
  const parsed = worklogDetailQuery.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ message: "Invalid query", errors: parsed.error.flatten() });
    return;
  }
  const { id } = parsed.data;
  const r = await db.query(
    `
    SELECT wa.id, wa.audit_date, wa.worklog_id, wa.issue_id, wa.issue_key, wa.summary, wa.description,
      wa.author_name, wa.author_account_id, wa.comment_text, wa.started, wa.time_spent_seconds,
      wa.classification, wa.reason, wa.flags, wa.project_key, wa.project_name,
      wa.issue_priority, wa.issue_created_at, wa.issue_updated_at,
      wa.issue_expected_time_seconds, wa.issue_actual_time_spent_seconds, wa.issue_remaining_estimate_seconds,
      wa.issue_original_estimate_seconds, wa.issue_has_original_estimate,
      wa.parent_issue_id, wa.parent_issue_key, wa.parent_summary, wa.ticket_url,
      wa.llm_quality_score, wa.llm_confidence, wa.llm_alignment, wa.llm_signals,
      wa.llm_model, wa.llm_review_hash, wa.llm_reviewed_at,
      wa.developer_id,
      COALESCE(u.name, d.name, '') AS matched_developer_name,
      wa.created_at
    ${worklogAuditFrom}
    WHERE wa.id = $1
    LIMIT 1
  `,
    [id]
  );
  if (!r.rows[0]) {
    res.status(404).json({ message: "Audit record not found" });
    return;
  }
  const audit = mapWorklogAuditRow(r.rows[0]);
  const issueRef = audit.issueId || audit.issueKey;
  const warnings = [];
  let ticket = fallbackTicketFromAudit(audit);
  let worklogs = audit.worklogId
    ? [
        {
          worklogId: audit.worklogId,
          authorName: audit.authorName ?? "",
          authorAccountId: audit.authorAccountId ?? "",
          started: audit.started ?? "",
          updatedAt: "",
          timeSpentSeconds: audit.timeSpentSeconds ?? 0,
          commentText: audit.commentText ?? ""
        }
      ]
    : [];
  let comments = [];

  if (issueRef && audit.projectKey) {
    try {
      const creds = await loadProjectJiraCredentials(audit.projectKey);
      const [liveTicket, liveWorklogs, liveComments] = await Promise.all([
        fetchIssueDetail(issueRef, creds),
        fetchIssueWorklogsAll(issueRef, creds),
        fetchIssueCommentsAll(issueRef, creds)
      ]);
      ticket = {
        ...ticket,
        ...liveTicket
      };
      worklogs = liveWorklogs.map(mapJiraWorklog);
      comments = liveComments;
    } catch (error) {
      warnings.push(error instanceof Error ? error.message : String(error));
    }
  } else {
    warnings.push("Missing issue or project reference; using stored audit details.");
  }

  const localParams = [];
  const localConditions = [];
  if (audit.issueId) {
    localParams.push(audit.issueId);
    localConditions.push(`wa.issue_id = $${localParams.length}`);
  }
  if (audit.issueKey) {
    localParams.push(audit.issueKey);
    localConditions.push(`wa.issue_key = $${localParams.length}`);
  }

  let localRelatedAudits = [];
  if (localConditions.length) {
    const related = await db.query(
      `
      SELECT wa.id, wa.audit_date, wa.worklog_id, wa.issue_id, wa.issue_key, wa.summary, wa.description,
        wa.author_name, wa.author_account_id, wa.comment_text, wa.started, wa.time_spent_seconds,
        wa.classification, wa.reason, wa.flags, wa.project_key, wa.project_name,
        wa.issue_priority, wa.issue_created_at, wa.issue_updated_at,
        wa.issue_expected_time_seconds, wa.issue_actual_time_spent_seconds, wa.issue_remaining_estimate_seconds,
        wa.issue_original_estimate_seconds, wa.issue_has_original_estimate,
        wa.parent_issue_id, wa.parent_issue_key, wa.parent_summary, wa.ticket_url,
        wa.llm_quality_score, wa.llm_confidence, wa.llm_alignment, wa.llm_signals,
        wa.llm_model, wa.llm_review_hash, wa.llm_reviewed_at,
        wa.developer_id,
        COALESCE(u.name, d.name, '') AS matched_developer_name,
        wa.created_at
      ${worklogAuditFrom}
      WHERE ${localConditions.join(" OR ")}
      ORDER BY wa.audit_date DESC, wa.started DESC NULLS LAST, wa.created_at DESC
      LIMIT 50
    `,
      localParams
    );
    localRelatedAudits = related.rows.map(mapWorklogAuditRow);
  }

  res.json({
    audit,
    ticket,
    worklogs,
    comments,
    localRelatedAudits,
    warnings
  });
});

const dailySummaryQuery = z.object({
  authorAccountId: z.string().min(1).transform((s) => s.trim()),
  projectKey: z
    .string()
    .optional()
    .transform((s) => (s == null ? "" : s.trim().toUpperCase())),
  days: z.coerce.number().int().min(1).max(90).optional().default(30)
});

const getWorklogAuditDailySummary = asyncHandler(async (req, res) => {
  const parsed = dailySummaryQuery.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ message: "Invalid query", errors: parsed.error.flatten() });
    return;
  }
  const { authorAccountId, projectKey, days } = parsed.data;
  const pk = projectKey ?? "";

  const result = await db.query(
    `
    WITH days AS (
      SELECT gs::date AS d
      FROM generate_series(
        (CURRENT_DATE - (($1::int) - 1) * INTERVAL '1 day')::date,
        CURRENT_DATE::date,
        INTERVAL '1 day'
      ) AS gs
    )
    SELECT days.d::text AS date,
      COALESCE(agg.activity, 'NONE') AS activity
    FROM days
    LEFT JOIN (
      SELECT audit_date,
        CASE
          WHEN bool_or(classification = 'LLM_ERROR') THEN 'LLM_ERROR'
          WHEN bool_or(classification = 'SUSPICIOUS') THEN 'SUSPICIOUS'
          WHEN bool_or(classification = 'NO_COMMENT') THEN 'NO_COMMENT'
          WHEN bool_or(classification = 'VALID') THEN 'VALID'
        END AS activity
      FROM worklog_audits
      WHERE author_account_id = $2
        AND audit_date >= (CURRENT_DATE - (($1::int) - 1) * INTERVAL '1 day')
        AND ($3::text = '' OR project_key = $3)
      GROUP BY audit_date
    ) agg ON agg.audit_date = days.d
    ORDER BY days.d ASC
  `,
    [days, authorAccountId, pk]
  );

  const cells = result.rows.map((row) => ({
    date: row.date,
    activity: row.activity
  }));
  const startDate = cells[0]?.date ?? null;
  const endDate = cells[cells.length - 1]?.date ?? null;

  res.json({
    authorAccountId,
    projectKey: pk || null,
    dayCount: cells.length,
    startDate,
    endDate,
    cells
  });
});

router.get("/worklogs/detail", authenticate, authorize(ROLES_ALL), getWorklogAuditDetail);
router.get("/worklogs/daily-summary", authenticate, authorize(ROLES_ALL), getWorklogAuditDailySummary);
router.get("/worklogs", authenticate, authorize(ROLES_ALL), listWorklogAudits);
router.get("/developer-activity", authenticate, authorize(ROLES_ALL), getDeveloperActivity);
router.get("/missing-logs/activity", authenticate, authorize(ROLES_ALL), getDeveloperMissingActivity);
router.get("/missing-logs", authenticate, authorize(ROLES_ALL), listMissingLogs);

export default router;
