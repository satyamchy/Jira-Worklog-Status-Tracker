import { Router } from "express";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { authenticate, authorize, ROLES_ALL } from "../middleware/auth.js";
import { asyncHandler } from "../middleware/async-handler.js";
import { db } from "../services/db.js";

const router = Router();

/** Resolve optional project label to stored project_key. */
async function resolveProjectNameForStorage(projectName) {
  if (projectName == null) return null;
  const t = String(projectName).trim();
  if (t === "") return null;
  const byKey = await db.query(`SELECT project_key FROM projects WHERE project_key = $1`, [t.toUpperCase()]);
  if (byKey.rows[0]) return byKey.rows[0].project_key;
  const byDisplay = await db.query(
    `SELECT project_key FROM projects WHERE LOWER(TRIM(COALESCE(NULLIF(TRIM(project_name), ''), NULLIF(TRIM(name), '')))) = LOWER(TRIM($1)) LIMIT 1`,
    [t]
  );
  if (byDisplay.rows[0]) return byDisplay.rows[0].project_key;
  return t;
}

const engineerSelect = `
      SELECT
        d.id,
        u.name,
        u.email,
        u.role AS "appRole",
        d.jira_account_id AS "jiraAccountId",
        p.project_key AS "projectJiraKey",
        COALESCE(NULLIF(TRIM(p.project_name), ''), NULLIF(TRIM(p.name), ''), p.project_key, '') AS "projectName",
        NULLIF(TRIM(u.employee_id), '') AS "employeeId",
        NULLIF(TRIM(d.manager_name), '') AS "managerName",
        NULLIF(TRIM(p.manager_name), '') AS "projectManagerName",
        CASE WHEN LOWER(TRIM(COALESCE(u.status, 'active'))) = 'inactive' THEN 'INACTIVE' ELSE 'ACTIVE' END AS status,
        COALESCE(d.send_email_reminders, true) AS "sendEmailReminders"
      FROM developers d
      LEFT JOIN users u ON u.id = d.user_id
      LEFT JOIN projects p ON p.id = d.project_id
`;

function buildEngineerListClause(query) {
  const conditions = [];
  const params = [];
  let i = 1;

  const projectKey = typeof query.projectKey === "string" ? query.projectKey.trim().toUpperCase() : "";
  if (projectKey) {
    conditions.push(`UPPER(TRIM(COALESCE(p.project_key, ''))) = $${i++}`);
    params.push(projectKey);
  }

  const status = typeof query.status === "string" ? query.status.trim().toLowerCase() : "all";
  if (status === "active") {
    conditions.push(`(
      (u.id IS NOT NULL AND LOWER(TRIM(COALESCE(u.status, 'active'))) <> 'inactive')
      OR (d.user_id IS NULL AND UPPER(TRIM(COALESCE(d.status, ''))) = 'ACTIVE')
    )`);
  } else if (status === "inactive") {
    conditions.push(`(
      (u.id IS NOT NULL AND LOWER(TRIM(COALESCE(u.status, ''))) = 'inactive')
      OR (d.user_id IS NULL AND UPPER(TRIM(COALESCE(d.status, ''))) = 'INACTIVE')
    )`);
  }

  const role = typeof query.role === "string" ? query.role.trim().toLowerCase() : "all";
  if (role === "admin") {
    conditions.push(`u.role = 'admin'`);
  } else if (role === "developer") {
    conditions.push(`(u.id IS NULL OR u.role = 'developer')`);
  }

  const q = typeof query.q === "string" ? query.q.trim() : "";
  if (q !== "") {
    conditions.push(`(
      COALESCE(u.name, d.name, '') ILIKE $${i}
      OR COALESCE(u.email, d.email, '') ILIKE $${i}
      OR COALESCE(p.project_key::text, '') ILIKE $${i}
      OR COALESCE(d.jira_account_id::text, '') ILIKE $${i}
      OR COALESCE(p.manager_name::text, '') ILIKE $${i}
    )`);
    params.push(`%${q}%`);
    i += 1;
  }

  const whereClause = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
  return { whereClause, params };
}

const performanceQuerySchema = z.object({
  projectKey: z.string().trim().toUpperCase().optional(),
  days: z.coerce.number().int().min(1).max(180).optional().default(90),
  fromDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  toDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional()
});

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

function calculatePerformanceAdherenceScore(summary, dayCount) {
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

function bracketFromPercentile(percentile, coverage) {
  if (coverage === "LIMITED") return "LIMITED";
  if (percentile >= 80) return "TOP";
  if (percentile >= 60) return "ABOVE_AVERAGE";
  if (percentile >= 40) return "AVERAGE";
  if (percentile >= 20) return "BELOW_AVERAGE";
  return "BOTTOM";
}

function samePlacementMetrics(a, b) {
  return (
    a.adherenceScore === b.adherenceScore &&
    a.summary.missingDays === b.summary.missingDays &&
    a.summary.suspiciousCount === b.summary.suspiciousCount &&
    a.summary.validCount === b.summary.validCount
  );
}

function rankPerformanceRows(rows) {
  const cohortSize = rows.length;
  const coverage = cohortSize < 3 ? "LIMITED" : "NORMAL";
  const sorted = [...rows].sort((a, b) => {
    if (b.adherenceScore !== a.adherenceScore) return b.adherenceScore - a.adherenceScore;
    if (a.summary.missingDays !== b.summary.missingDays) return a.summary.missingDays - b.summary.missingDays;
    if (a.summary.suspiciousCount !== b.summary.suspiciousCount) return a.summary.suspiciousCount - b.summary.suspiciousCount;
    if (b.summary.validCount !== a.summary.validCount) return b.summary.validCount - a.summary.validCount;
    return a.name.localeCompare(b.name);
  });

  let previous = null;
  let currentRank = 0;
  return sorted.map((row, idx) => {
    if (!previous || !samePlacementMetrics(row, previous)) {
      currentRank = idx + 1;
    }
    previous = row;
    const percentile = cohortSize <= 1 ? 100 : Math.round(((cohortSize - currentRank) / (cohortSize - 1)) * 100);
    return {
      ...row,
      rank: currentRank,
      percentile,
      bracket: bracketFromPercentile(percentile, coverage)
    };
  });
}

const listDeveloperPerformance = asyncHandler(async (req, res) => {
  const parsed = performanceQuerySchema.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ message: "Invalid query", errors: parsed.error.flatten() });
    return;
  }
  const { projectKey, days, fromDate, toDate } = parsed.data;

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

  const dayCount = inclusiveDayCount(parseDateOnly(startDate), parseDateOnly(endDate));
  const result = await db.query(
    `
    WITH cohort AS (
      SELECT
        d.id AS developer_id,
        COALESCE(u.name, d.name, '') AS name,
        COALESCE(u.email, d.email, '') AS email,
        d.jira_account_id,
        p.id AS project_id,
        p.project_key,
        COALESCE(NULLIF(TRIM(p.project_name), ''), NULLIF(TRIM(p.name), ''), p.project_key, '') AS project_name
      FROM developers d
      LEFT JOIN users u ON u.id = d.user_id
      LEFT JOIN projects p ON p.id = d.project_id
      WHERE (
        (u.id IS NOT NULL AND LOWER(TRIM(COALESCE(u.status, 'active'))) <> 'inactive')
        OR (d.user_id IS NULL AND UPPER(TRIM(COALESCE(d.status, 'ACTIVE'))) = 'ACTIVE')
      )
        AND ($1::text IS NULL OR UPPER(TRIM(COALESCE(p.project_key, ''))) = $1::text)
    ),
    days AS (
      SELECT gs::date AS d
      FROM generate_series($2::date, $3::date, INTERVAL '1 day') AS gs
    ),
    audit AS (
      SELECT
        developer_id,
        project_key,
        audit_date,
        COUNT(*)::int AS audit_worklogs,
        COALESCE(SUM(time_spent_seconds), 0)::int AS audit_time_spent_seconds,
        COUNT(*) FILTER (WHERE classification = 'VALID')::int AS valid_count,
        COUNT(*) FILTER (WHERE classification = 'SUSPICIOUS')::int AS suspicious_count,
        COUNT(*) FILTER (WHERE classification = 'NO_COMMENT')::int AS no_comment_count,
        COUNT(*) FILTER (WHERE classification = 'LLM_ERROR')::int AS llm_error_count,
        COUNT(*) FILTER (WHERE COALESCE(issue_has_original_estimate, false))::int AS with_estimate_worklogs,
        COUNT(*) FILTER (WHERE NOT COALESCE(issue_has_original_estimate, false))::int AS missing_estimate_worklogs
      FROM worklog_audits
      WHERE audit_date BETWEEN $2::date AND $3::date
      GROUP BY developer_id, project_key, audit_date
    ),
    daily AS (
      SELECT
        c.developer_id,
        c.name,
        c.email,
        c.jira_account_id,
        c.project_key,
        c.project_name,
        COALESCE(dls.has_logged, audit.audit_worklogs > 0, false) AS has_logged,
        COALESCE(dls.reminder_email_status, 'NOT_REQUIRED') AS reminder_email_status,
        COALESCE(dls.total_worklogs, audit.audit_worklogs, 0)::int AS total_worklogs,
        COALESCE(dls.total_time_spent_seconds, audit.audit_time_spent_seconds, 0)::int AS total_time_spent_seconds,
        COALESCE(audit.valid_count, 0)::int AS valid_count,
        COALESCE(audit.suspicious_count, 0)::int AS suspicious_count,
        COALESCE(audit.no_comment_count, 0)::int AS no_comment_count,
        COALESCE(audit.llm_error_count, 0)::int AS llm_error_count,
        COALESCE(audit.with_estimate_worklogs, 0)::int AS with_estimate_worklogs,
        COALESCE(audit.missing_estimate_worklogs, 0)::int AS missing_estimate_worklogs
      FROM cohort c
      CROSS JOIN days
      LEFT JOIN developer_logs_status dls
        ON dls.developer_id = c.developer_id
        AND dls.project_id = c.project_id
        AND dls.log_date = days.d
      LEFT JOIN audit
        ON audit.developer_id = c.developer_id
        AND audit.project_key = c.project_key
        AND audit.audit_date = days.d
    )
    SELECT
      developer_id,
      name,
      email,
      jira_account_id,
      project_key,
      project_name,
      COUNT(*) FILTER (WHERE has_logged)::int AS logged_days,
      COUNT(*) FILTER (WHERE NOT has_logged)::int AS missing_days,
      COUNT(*) FILTER (WHERE reminder_email_status = 'SENT')::int AS reminder_days,
      COALESCE(SUM(total_worklogs), 0)::int AS total_worklogs,
      COALESCE(SUM(total_time_spent_seconds), 0)::int AS total_time_spent_seconds,
      COALESCE(SUM(valid_count), 0)::int AS valid_count,
      COALESCE(SUM(suspicious_count), 0)::int AS suspicious_count,
      COALESCE(SUM(no_comment_count), 0)::int AS no_comment_count,
      COALESCE(SUM(llm_error_count), 0)::int AS llm_error_count,
      COALESCE(SUM(with_estimate_worklogs), 0)::int AS with_estimate_worklogs,
      COALESCE(SUM(missing_estimate_worklogs), 0)::int AS missing_estimate_worklogs
    FROM daily
    GROUP BY developer_id, name, email, jira_account_id, project_key, project_name
  `,
    [projectKey || null, startDate, endDate]
  );

  const baseRows = result.rows.map((r) => {
    const withEstimateWorklogs = Number(r.with_estimate_worklogs ?? 0);
    const missingEstimateWorklogs = Number(r.missing_estimate_worklogs ?? 0);
    const estimateTotal = withEstimateWorklogs + missingEstimateWorklogs;
    const summary = {
      loggedDays: Number(r.logged_days ?? 0),
      missingDays: Number(r.missing_days ?? 0),
      reminderDays: Number(r.reminder_days ?? 0),
      totalWorklogs: Number(r.total_worklogs ?? 0),
      totalTimeSpentSeconds: Number(r.total_time_spent_seconds ?? 0),
      validCount: Number(r.valid_count ?? 0),
      suspiciousCount: Number(r.suspicious_count ?? 0),
      noCommentCount: Number(r.no_comment_count ?? 0),
      llmErrorCount: Number(r.llm_error_count ?? 0),
      withEstimateWorklogs,
      missingEstimateWorklogs,
      estimateCoveragePercent: estimateTotal > 0 ? Math.round((withEstimateWorklogs / estimateTotal) * 100) : 0
    };
    const adherenceScore = calculatePerformanceAdherenceScore(summary, dayCount);
    return {
      developerId: String(r.developer_id),
      name: r.name ?? "",
      email: r.email ?? "",
      jiraAccountId: r.jira_account_id ?? "",
      projectKey: r.project_key ?? "",
      projectName: r.project_name ?? "",
      adherenceScore,
      summary
    };
  });

  const rows = rankPerformanceRows(baseRows);
  const byAverageDistance = [...rows].sort((a, b) => Math.abs(a.percentile - 50) - Math.abs(b.percentile - 50) || a.rank - b.rank);

  res.json({
    startDate,
    endDate,
    dayCount,
    cohortSize: rows.length,
    coverage: rows.length < 3 ? "LIMITED" : "NORMAL",
    scoreBasis: "PROCESS_ADHERENCE",
    rows,
    topPerformers: rows.slice(0, 3),
    averagePerformers: byAverageDistance.slice(0, 3),
    bottomPerformers: rows.slice(-3).reverse()
  });
});

const listEngineers = asyncHandler(async (req, res) => {
  const page = Math.max(1, Number(req.query.page) || 1);
  const pageSize = Math.min(100, Math.max(1, Number(req.query.pageSize) || 20));
  const offset = (page - 1) * pageSize;

  const { whereClause, params } = buildEngineerListClause({
    projectKey: req.query.projectKey,
    status: req.query.status,
    role: req.query.role,
    q: req.query.q
  });

  const countResult = await db.query(
    `
    SELECT COUNT(*)::int AS total
    FROM developers d
    LEFT JOIN users u ON u.id = d.user_id
    LEFT JOIN projects p ON p.id = d.project_id
    ${whereClause}
  `,
    params
  );

  const listResult = await db.query(
    `
    ${engineerSelect}
    ${whereClause}
    ORDER BY d.id DESC
    LIMIT $${params.length + 1} OFFSET $${params.length + 2}
  `,
    [...params, pageSize, offset]
  );

  res.json({
    rows: listResult.rows,
    total: countResult.rows[0].total,
    page,
    pageSize
  });
});

const getEngineer = asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1) {
    res.status(400).json({ message: "Invalid developer id" });
    return;
  }

  const result = await db.query(
    `
    ${engineerSelect}
    WHERE d.id = $1
    LIMIT 1
  `,
    [id]
  );
  if (!result.rows[0]) {
    res.status(404).json({ message: "Developer not found" });
    return;
  }
  res.json(result.rows[0]);
});

const updateEngineerSchema = z.object({
  name: z.string().min(1).optional(),
  email: z.string().email().optional(),
  role: z.enum(["admin", "developer"]).optional(),
  status: z.enum(["ACTIVE", "INACTIVE"]).optional(),
  jiraAccountId: z.union([z.string(), z.null()]).optional(),
  managerName: z.union([z.string(), z.null()]).optional(),
  projectName: z.union([z.string(), z.null()]).optional(),
  employeeId: z.union([z.string(), z.null()]).optional(),
  adminPassword: z.string().min(8).optional(),
  sendEmailReminders: z.boolean().optional()
});

const updateEngineer = asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1) {
    res.status(400).json({ message: "Invalid developer id" });
    return;
  }
  const parsed = updateEngineerSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ message: "Invalid input", errors: parsed.error.flatten() });
    return;
  }
  const patch = parsed.data;

  const devRow = await db.query(`SELECT id, user_id FROM developers WHERE id = $1`, [id]);
  if (!devRow.rows[0]) {
    res.status(404).json({ message: "Developer not found" });
    return;
  }
  const userId = devRow.rows[0].user_id;
  if (!userId) {
    res.status(400).json({ message: "Developer record is missing user link; contact support" });
    return;
  }

  const userRow = await db.query(`SELECT id, password_hash, role FROM users WHERE id = $1`, [userId]);
  const ur = userRow.rows[0];
  if (!ur) {
    res.status(400).json({ message: "User not found for this developer" });
    return;
  }

  if (patch.role === "admin") {
    const needsPw = !ur.password_hash;
    if (needsPw && (!patch.adminPassword || patch.adminPassword.length < 8)) {
      res.status(400).json({ message: "Password is required (min 8 characters) when role is admin" });
      return;
    }
  }

  const client = await db.connect();
  try {
    await client.query("BEGIN");

    if (patch.name !== undefined) {
      await client.query(`UPDATE users SET name = $1 WHERE id = $2`, [patch.name.trim(), userId]);
    }
    if (patch.email !== undefined) {
      await client.query(`UPDATE users SET email = LOWER(TRIM($1)) WHERE id = $2`, [patch.email.trim(), userId]);
    }
    if (patch.employeeId !== undefined) {
      await client.query(`UPDATE users SET employee_id = $1 WHERE id = $2`, [
        patch.employeeId == null ? "" : String(patch.employeeId).trim(),
        userId
      ]);
    }
    if (patch.status !== undefined) {
      const st = patch.status === "INACTIVE" ? "inactive" : "active";
      await client.query(`UPDATE users SET status = $1 WHERE id = $2`, [st, userId]);
    }
    if (patch.role !== undefined) {
      if (patch.role === "admin") {
        if (patch.adminPassword) {
          const hash = await bcrypt.hash(patch.adminPassword, 10);
          await client.query(`UPDATE users SET role = 'admin', password_hash = $1 WHERE id = $2`, [hash, userId]);
        } else {
          await client.query(`UPDATE users SET role = 'admin' WHERE id = $1`, [userId]);
        }
      } else {
        await client.query(`UPDATE users SET role = 'developer' WHERE id = $1`, [userId]);
      }
    }
    if (patch.adminPassword && patch.role !== "admin") {
      const hash = await bcrypt.hash(patch.adminPassword, 10);
      await client.query(`UPDATE users SET password_hash = $1 WHERE id = $2`, [hash, userId]);
    }

    const dFields = [];
    const dVals = [];
    let di = 1;
    if (patch.jiraAccountId !== undefined) {
      dFields.push(`jira_account_id = $${di++}`);
      const v = patch.jiraAccountId == null ? null : String(patch.jiraAccountId).trim();
      dVals.push(v === "" ? null : v);
    }
    if (patch.managerName !== undefined) {
      dFields.push(`manager_name = $${di++}`);
      dVals.push(patch.managerName == null ? "" : String(patch.managerName).trim());
    }
    if (patch.projectName !== undefined) {
      const resolved =
        patch.projectName == null || String(patch.projectName).trim() === ""
          ? null
          : await resolveProjectNameForStorage(patch.projectName);
      dFields.push(`project_name = $${di++}`);
      dVals.push(resolved);
      if (resolved) {
        const pr = await client.query(`SELECT id FROM projects WHERE project_key = $1`, [resolved]);
        dFields.push(`project_id = $${di++}`);
        dVals.push(pr.rows[0]?.id ?? null);
      } else {
        dFields.push(`project_id = $${di++}`);
        dVals.push(null);
      }
    }
    if (patch.status !== undefined) {
      dFields.push(`status = $${di++}`);
      dVals.push(patch.status);
    }
    if (patch.name !== undefined) {
      dFields.push(`name = $${di++}`);
      dVals.push(patch.name.trim());
    }
    if (patch.email !== undefined) {
      dFields.push(`email = $${di++}`);
      dVals.push(patch.email.trim().toLowerCase());
    }
    if (patch.sendEmailReminders !== undefined) {
      dFields.push(`send_email_reminders = $${di++}`);
      dVals.push(Boolean(patch.sendEmailReminders));
    }

    if (dFields.length > 0) {
      dVals.push(id);
      await client.query(`UPDATE developers SET ${dFields.join(", ")} WHERE id = $${di}`, dVals);
    }

    await client.query("COMMIT");
  } catch (e) {
    await client.query("ROLLBACK");
    if (e && typeof e === "object" && "code" in e && e.code === "23505") {
      res.status(409).json({ message: "Duplicate email or conflicting unique constraint" });
      return;
    }
    throw e;
  } finally {
    client.release();
  }

  const row = await db.query(`${engineerSelect} WHERE d.id = $1`, [id]);
  res.json(row.rows[0]);
});

const deleteEngineer = asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1) {
    res.status(400).json({ message: "Invalid developer id" });
    return;
  }
  const del = await db.query(`DELETE FROM developers WHERE id = $1 RETURNING id`, [id]);
  if (!del.rows[0]) {
    res.status(404).json({ message: "Developer not found" });
    return;
  }
  res.status(204).end();
});

router.get("/", authenticate, authorize(ROLES_ALL), listEngineers);
router.get("/performance", authenticate, authorize(ROLES_ALL), listDeveloperPerformance);
router.get("/:id", authenticate, authorize(ROLES_ALL), getEngineer);
router.patch("/:id", authenticate, authorize(["admin"]), updateEngineer);
router.delete("/:id", authenticate, authorize(["admin"]), deleteEngineer);

export default router;
