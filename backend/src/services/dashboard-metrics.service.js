import { db } from "./db.js";

/**
 * @param {string | null | undefined} projectKeyRaw  UPPER project key or null for all projects
 */
export async function getDashboardMetrics(projectKeyRaw) {
  const pk = projectKeyRaw?.trim() ? projectKeyRaw.trim().toUpperCase() : null;
  const args = pk ? [pk] : [];

  const projectCond = pk ? "AND p.project_key = $1" : "";
  const projectCondDls = pk ? "AND p.project_key = $1" : "";
  const waCond = pk ? "AND wa.project_key = $1" : "";

  const [
    totalProjects,
    totalManagers,
    totalDevelopers,
    activeDevelopers,
    loggedToday,
    missingToday,
    weeklyLogged,
    auditSplit,
    projectBars,
    consistency
  ] = await Promise.all([
    db.query(
      pk ? `SELECT COUNT(*)::int AS c FROM projects WHERE project_key = $1` : `SELECT COUNT(*)::int AS c FROM projects`,
      args
    ),
    db.query(
      pk
        ? `SELECT COUNT(*)::int AS c FROM (SELECT DISTINCT TRIM(manager_name) AS m FROM projects WHERE TRIM(COALESCE(manager_name, '')) <> '' AND project_key = $1) t`
        : `SELECT COUNT(*)::int AS c FROM (SELECT DISTINCT TRIM(manager_name) AS m FROM projects WHERE TRIM(COALESCE(manager_name, '')) <> '') t`,
      args
    ),
    db.query(
      `
      SELECT COUNT(*)::int AS c
      FROM developers d
      JOIN projects p ON p.id = d.project_id
      WHERE 1=1 ${projectCond}
    `,
      args
    ),
    db.query(
      `
      SELECT COUNT(*)::int AS c
      FROM developers d
      JOIN projects p ON p.id = d.project_id
      LEFT JOIN users u ON u.id = d.user_id
      WHERE 1=1 ${projectCond}
        AND (
          (u.id IS NOT NULL AND LOWER(TRIM(COALESCE(u.status, 'active'))) <> 'inactive')
          OR (d.user_id IS NULL AND UPPER(TRIM(COALESCE(d.status, ''))) = 'ACTIVE')
        )
    `,
      args
    ),
    db.query(
      `
      SELECT COUNT(DISTINCT dls.developer_id)::int AS c
      FROM developer_logs_status dls
      JOIN projects p ON p.id = dls.project_id
      WHERE dls.log_date = CURRENT_DATE AND dls.has_logged = true ${projectCondDls}
    `,
      args
    ),
    db.query(
      `
      SELECT COUNT(DISTINCT dls.developer_id)::int AS c
      FROM developer_logs_status dls
      JOIN projects p ON p.id = dls.project_id
      WHERE dls.log_date = CURRENT_DATE AND dls.has_logged = false ${projectCondDls}
    `,
      args
    ),
    db.query(
      `
      SELECT to_char(gs.d::date, 'MM-DD') AS day, COALESCE(x.cnt, 0)::int AS count
      FROM generate_series((CURRENT_DATE - INTERVAL '6 day')::date, CURRENT_DATE::date, INTERVAL '1 day') AS gs(d)
      LEFT JOIN (
        SELECT dls.log_date::date AS d, COUNT(*)::int AS cnt
        FROM developer_logs_status dls
        JOIN projects p ON p.id = dls.project_id
        WHERE dls.has_logged = true ${projectCondDls}
        GROUP BY dls.log_date::date
      ) x ON x.d = gs.d::date
      ORDER BY gs.d
    `,
      args
    ),
    db.query(
      `
      SELECT
        COUNT(*) FILTER (WHERE classification IN ('SUSPICIOUS', 'NO_COMMENT'))::int AS suspicious,
        COUNT(*) FILTER (WHERE classification = 'LLM_ERROR')::int AS llm_error,
        COUNT(*) FILTER (WHERE classification = 'VALID')::int AS genuine
      FROM worklog_audits wa
      WHERE wa.audit_date >= (CURRENT_DATE - INTERVAL '30 day')::date ${waCond}
    `,
      args
    ),
    db.query(
      `
      SELECT p.project_key AS project,
        COUNT(d.id) FILTER (
          WHERE (
            (u.id IS NOT NULL AND LOWER(TRIM(COALESCE(u.status, 'active'))) <> 'inactive')
            OR (d.user_id IS NULL AND UPPER(TRIM(COALESCE(d.status, ''))) = 'ACTIVE')
          )
        )::int AS value
      FROM projects p
      LEFT JOIN developers d ON d.project_id = p.id
      LEFT JOIN users u ON u.id = d.user_id
      WHERE 1=1 ${pk ? "AND p.project_key = $1" : ""}
      GROUP BY p.id, p.project_key
      ORDER BY p.project_key
    `,
      args
    ),
    db.query(
      `
      SELECT to_char(gs.d::date, 'MM-DD') AS day,
        CASE WHEN COALESCE(roster.c, 0) = 0 THEN 0
        ELSE ROUND(100.0 * COALESCE(logged.c, 0) / roster.c)::int
        END AS rate
      FROM generate_series((CURRENT_DATE - INTERVAL '6 day')::date, CURRENT_DATE::date, INTERVAL '1 day') AS gs(d)
      LEFT JOIN (
        SELECT dls.log_date::date AS d, COUNT(DISTINCT dls.developer_id)::int AS c
        FROM developer_logs_status dls
        JOIN projects p ON p.id = dls.project_id
        WHERE dls.has_logged = true ${projectCondDls}
        GROUP BY dls.log_date::date
      ) logged ON logged.d = gs.d::date
      LEFT JOIN (
        SELECT dls.log_date::date AS d, COUNT(DISTINCT dls.developer_id)::int AS c
        FROM developer_logs_status dls
        JOIN projects p ON p.id = dls.project_id
        WHERE 1=1 ${projectCondDls}
        GROUP BY dls.log_date::date
      ) roster ON roster.d = gs.d::date
      ORDER BY gs.d
    `,
      args
    )
  ]);

  const suspicious = auditSplit.rows[0]?.suspicious ?? 0;
  const llmError = auditSplit.rows[0]?.llm_error ?? 0;
  const genuine = auditSplit.rows[0]?.genuine ?? 0;

  return {
    projectKey: pk,
    totalProjects: totalProjects.rows[0]?.c ?? 0,
    totalManagers: totalManagers.rows[0]?.c ?? 0,
    totalDevelopers: totalDevelopers.rows[0]?.c ?? 0,
    activeDevelopers: activeDevelopers.rows[0]?.c ?? 0,
    developersLoggedToday: loggedToday.rows[0]?.c ?? 0,
    missingLogUsers: missingToday.rows[0]?.c ?? 0,
    charts: {
      weeklyLoggedByDay: weeklyLogged.rows.map((r) => ({ day: String(r.day).trim(), count: r.count })),
      suspiciousVsGenuine: [
        { name: "Suspicious", value: suspicious, fill: "#ef4444" },
        { name: "LLM error", value: llmError, fill: "#94a3b8" },
        { name: "Genuine", value: genuine, fill: "#22c55e" }
      ],
      projectActiveDevelopers: projectBars.rows.map((r) => ({ project: r.project, value: r.value })),
      logConsistencyByDay: consistency.rows.map((r) => ({ day: String(r.day).trim(), score: r.rate }))
    }
  };
}
