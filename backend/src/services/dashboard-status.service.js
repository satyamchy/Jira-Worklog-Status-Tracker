import { db } from "./db.js";
import { normalizePersonKey } from "../utils/worklog-developer-match.js";

const NO_LOG_REASON = "No worklog submitted";

/** Map raw worklog_audits.classification to dashboard status + reason. */
function mapClassificationToDashboard(classification, reason) {
  if (classification === "VALID") {
    return { dashboardStatus: "VALID", reason: reason || "Good worklog" };
  }
  if (classification === "SUSPICIOUS") {
    return { dashboardStatus: "SUSPICIOUS", reason: reason || "Poor description" };
  }
  if (classification === "NO_COMMENT") {
    return { dashboardStatus: "SUSPICIOUS", reason: reason || "Worklog comment missing." };
  }
  if (classification === "LLM_ERROR") {
    return { dashboardStatus: "LLM_ERROR", reason: reason || "LLM review failed" };
  }
  return { dashboardStatus: "SUSPICIOUS", reason: reason || String(classification) };
}

function aggregateAuditsForAuthor(rows) {
  let hasLlmError = false;
  let llmErrorReason = "";
  let hasSuspicious = false;
  let suspiciousReason = "";
  let validReason = "Good worklog";
  for (const r of rows) {
    const m = mapClassificationToDashboard(r.classification, r.reason);
    if (m.dashboardStatus === "LLM_ERROR") {
      hasLlmError = true;
      if (!llmErrorReason) llmErrorReason = m.reason;
    } else if (m.dashboardStatus === "SUSPICIOUS") {
      hasSuspicious = true;
      if (!suspiciousReason) suspiciousReason = m.reason;
    } else {
      validReason = m.reason;
    }
  }
  if (hasLlmError) {
    return { dashboardStatus: "LLM_ERROR", reason: llmErrorReason || "LLM review failed" };
  }
  if (hasSuspicious) {
    return { dashboardStatus: "SUSPICIOUS", reason: suspiciousReason || "Poor description" };
  }
  return { dashboardStatus: "VALID", reason: validReason };
}

function rowMatchesSearch(row, qLower) {
  if (!qLower) return true;
  const parts = [
    row.name,
    row.email ?? "",
    row.jiraAccountId ?? "",
    row.managerName ?? ""
  ];
  return parts.some((p) => p.toLowerCase().includes(qLower));
}

/**
 * Logical merge (no physical merge): developers roster + worklog_audits + developer_logs_status.
 * @param {string} projectKeyRaw
 * @param {string} dateRaw  YYYY-MM-DD
 * @param {string} [qRaw]  optional case-insensitive substring match on name / email / jira id / manager
 */
export async function getDashboardEngineerStatus(projectKeyRaw, dateRaw, qRaw = "") {
  const projectKey = (projectKeyRaw ?? "").trim().toUpperCase();
  const date = (dateRaw ?? "").trim().slice(0, 10);
  const qLower = (qRaw ?? "").trim().toLowerCase();

  if (!projectKey || !date) {
    return {
      projectKey: projectKey || null,
      date: date || null,
      engineers: [],
      summary: { total: 0, valid: 0, suspicious: 0, llmError: 0, noLog: 0, noData: 0 }
    };
  }

  const [devs, auditsRes, statusRes] = await Promise.all([
    db.query(
      `
      SELECT
        d.id,
        COALESCE(u.name, d.name, '') AS name,
        COALESCE(u.email, d.email, '') AS email,
        d.jira_account_id,
        NULLIF(TRIM(d.manager_name), '') AS manager_name,
        CASE WHEN LOWER(TRIM(COALESCE(u.status, 'active'))) = 'inactive' THEN 'INACTIVE' ELSE COALESCE(d.status, 'ACTIVE') END AS status
      FROM developers d
      LEFT JOIN users u ON u.id = d.user_id
      WHERE d.project_id = (SELECT id FROM projects WHERE project_key = $1 LIMIT 1)
      ORDER BY COALESCE(u.name, d.name, '')
    `,
      [projectKey]
    ),
    db.query(
      `
      SELECT author_account_id, author_name, classification, reason
      FROM worklog_audits
      WHERE project_key = $1 AND audit_date = $2::date
    `,
      [projectKey, date]
    ),
    db.query(
      `
      SELECT
        dls.developer_id,
        dls.jira_account_id,
        dls.has_logged,
        dls.reminder_email_status
      FROM developer_logs_status dls
      JOIN projects p ON p.id = dls.project_id
      WHERE p.project_key = $1 AND dls.log_date = $2::date
    `,
      [projectKey, date]
    )
  ]);

  const auditsByAuthorId = new Map();
  const auditsByAuthorName = new Map();
  for (const row of auditsRes.rows) {
    const id = row.author_account_id ? String(row.author_account_id).trim() : "";
    if (id) {
      if (!auditsByAuthorId.has(id)) auditsByAuthorId.set(id, []);
      auditsByAuthorId.get(id).push(row);
    }
    const nameKey = normalizePersonKey(row.author_name);
    if (nameKey) {
      if (!auditsByAuthorName.has(nameKey)) auditsByAuthorName.set(nameKey, []);
      auditsByAuthorName.get(nameKey).push(row);
    }
  }

  const statusByJira = new Map();
  const statusByDeveloperId = new Map();
  for (const row of statusRes.rows) {
    statusByDeveloperId.set(String(row.developer_id), row);
    const jiraId = row.jira_account_id ? String(row.jira_account_id).trim() : "";
    if (jiraId) statusByJira.set(jiraId, row);
  }

  const engineers = [];
  for (const d of devs.rows) {
    const jira = d.jira_account_id ? String(d.jira_account_id).trim() : "";
    const nameKey = normalizePersonKey(d.name);

    const base = {
      developerId: String(d.id),
      name: d.name,
      email: d.email ?? "",
      jiraAccountId: jira,
      managerName: d.manager_name ?? "",
      engineerStatus: d.status ?? ""
    };

    let auditList =
      (jira && auditsByAuthorId.get(jira)) ||
      (nameKey && auditsByAuthorName.get(nameKey)) ||
      null;

    let row;
    if (auditList?.length) {
      const agg = aggregateAuditsForAuthor(auditList);
      row = {
        ...base,
        dashboardStatus: agg.dashboardStatus,
        reason: agg.reason,
        emailSent: null
      };
    } else {
      const statusRow = statusByDeveloperId.get(String(d.id)) ?? (jira ? statusByJira.get(jira) : null);
      if (statusRow && statusRow.has_logged === false) {
        row = {
          ...base,
          dashboardStatus: "NO_LOG",
          reason: NO_LOG_REASON,
          emailSent: statusRow.reminder_email_status === "SENT"
        };
      } else if (statusRow && statusRow.has_logged === true) {
        row = {
          ...base,
          dashboardStatus: "VALID",
          reason: "Good worklog",
          emailSent: null
        };
      } else if (!jira && !nameKey) {
        row = {
          ...base,
          dashboardStatus: "NO_DATA",
          reason: "No Jira account or name to match worklogs",
          emailSent: null
        };
      } else {
        row = {
          ...base,
          dashboardStatus: "NO_DATA",
          reason: "No batch data for this date",
          emailSent: null
        };
      }
    }

    if (rowMatchesSearch(row, qLower)) engineers.push(row);
  }

  const summary = {
    total: engineers.length,
    valid: engineers.filter((e) => e.dashboardStatus === "VALID").length,
    suspicious: engineers.filter((e) => e.dashboardStatus === "SUSPICIOUS").length,
    llmError: engineers.filter((e) => e.dashboardStatus === "LLM_ERROR").length,
    noLog: engineers.filter((e) => e.dashboardStatus === "NO_LOG").length,
    noData: engineers.filter((e) => e.dashboardStatus === "NO_DATA").length
  };

  return { projectKey, date, engineers, summary };
}
