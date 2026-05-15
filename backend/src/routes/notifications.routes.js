import { Router } from "express";
import { z } from "zod";
import { authenticate, authorize, ROLES_ALL } from "../middleware/auth.js";
import { asyncHandler } from "../middleware/async-handler.js";
import { db } from "../services/db.js";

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
    authorName: row.author_name,
    authorAccountId: row.author_account_id,
    commentText: row.comment_text,
    started: row.started,
    timeSpentSeconds: row.time_spent_seconds,
    classification: row.classification,
    reason: row.reason,
    flags: normalizeFlags(row.flags),
    projectKey: row.project_key ?? "",
    projectName: row.project_name ?? row.project_key ?? "",
    issuePriority: row.issue_priority ?? "",
    issueCreatedAt: ts(row.issue_created_at),
    issueUpdatedAt: ts(row.issue_updated_at),
    issueExpectedTimeSeconds: row.issue_expected_time_seconds != null ? Number(row.issue_expected_time_seconds) : 0,
    issueActualTimeSpentSeconds: row.issue_actual_time_spent_seconds != null ? Number(row.issue_actual_time_spent_seconds) : 0,
    issueRemainingEstimateSeconds: row.issue_remaining_estimate_seconds != null ? Number(row.issue_remaining_estimate_seconds) : 0,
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
  days: z.coerce.number().int().min(1).max(90).optional().default(30)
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
  res.json(mapWorklogAuditRow(r.rows[0]));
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
          WHEN bool_or(classification = 'SUSPICIOUS') THEN 'SUSPICIOUS'
          WHEN bool_or(classification = 'NO_COMMENT') THEN 'NO_COMMENT'
          WHEN bool_or(classification = 'LLM_ERROR') THEN 'LLM_ERROR'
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
router.get("/missing-logs/activity", authenticate, authorize(ROLES_ALL), getDeveloperMissingActivity);
router.get("/missing-logs", authenticate, authorize(ROLES_ALL), listMissingLogs);

export default router;
