import { env } from "../config/env.js";
import { sendMissingLogReminderEmail } from "./email.service.js";
import { buildJiraCredentials, fetchProjectWorklogsSince } from "./jira.service.js";
import { db } from "./db.js";
import { categorizeDescriptionWithLlm } from "./langchain-llm.service.js";
import {
  buildWorklogAuthorIndexes,
  findDeveloperForWorklog,
  getWorklogsForDeveloper
} from "../utils/worklog-developer-match.js";
import { collectBatchLogDates, worklogLogDate } from "../utils/worklog-log-date.js";

/**
 * Main batch runner
 * This function controls the complete flow:
 *
 * 1. Fetch developers
 * 2. Fetch Jira worklogs
 * 3. Group logs by Jira account
 * 4. Send reminder emails for missing logs
 * 5. Classify logs
 * 6. Persist daily developer log status (all developers)
 * 7. Return batch summary
 */
function toPgTimestamptz(value) {
  if (value == null || value === "") return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function getProjectKey(projectName) {
  const projectKey = (projectName ?? "").trim().toUpperCase() || (env.JIRA_PROJECT_KEYS ?? "").split(",")[0]?.trim();
  if (!projectKey) {
    throw new Error("projectName is required (or set JIRA_PROJECT_KEYS).");
  }
  return projectKey;
}
async function fetchDevelopers(projectKey) {
  const result = await db.query(
    `
    SELECT
      d.id AS "developerId",
      COALESCE(u.name, d.name, '') AS name,
      COALESCE(u.email, d.email, '') AS email,
      d.jira_account_id AS "jiraAccountId",
      COALESCE(d.send_email_reminders, true) AS "sendEmailReminders",
      NULLIF(TRIM(d.manager_name), '') AS "managerName",
      CASE WHEN LOWER(TRIM(COALESCE(u.status, 'active'))) = 'inactive' THEN 'INACTIVE' ELSE COALESCE(d.status, 'ACTIVE') END AS status
    FROM developers d
    LEFT JOIN users u ON u.id = d.user_id
    WHERE d.project_id = (SELECT id FROM projects WHERE project_key = $1 LIMIT 1)
      AND (
        (u.id IS NOT NULL AND LOWER(TRIM(COALESCE(u.status, 'active'))) <> 'inactive')
        OR (d.user_id IS NULL AND UPPER(TRIM(COALESCE(d.status, ''))) = 'ACTIVE')
      )
  `,
    [projectKey]
  );

  return result.rows;
}

async function getProjectIdByKey(projectKey) {
  const result = await db.query(`SELECT id FROM projects WHERE project_key = $1 LIMIT 1`, [projectKey]);
  return result.rows[0]?.id ?? null;
}

async function getProjectDisplayName(projectKey) {
  const result = await db.query(
    `
    SELECT COALESCE(NULLIF(TRIM(project_name), ''), NULLIF(TRIM(name), ''), project_key) AS display_name
    FROM projects
    WHERE project_key = $1
    LIMIT 1
  `,
    [projectKey]
  );
  return result.rows[0]?.display_name ?? projectKey;
}

async function loadJiraCredentialsForProject(projectKey) {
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
    throw new Error(`Project '${projectKey}' not found in database.`);
  }
  return buildJiraCredentials(row.jira_base_url, row.jira_email, row.jira_api_token);
}

/**
 * Send missing-log reminders for one calendar day.
 * @returns {Promise<Map<string, 'SENT' | 'FAILED' | 'SKIPPED'>>} key = `${developerId}:${logDate}`
 */
async function sendReminderEmails(developersMissingOnDate = [], logDate) {
  /** @type {Map<string, 'SENT' | 'FAILED' | 'SKIPPED'>} */
  const emailStatusByKey = new Map();

  if (!env.ENABLE_EMAIL_NOTIFICATIONS) {
    console.log("[email] notifications disabled");
    for (const dev of developersMissingOnDate) {
      emailStatusByKey.set(`${dev.developerId}:${logDate}`, "SKIPPED");
    }
    return emailStatusByKey;
  }

  await Promise.allSettled(
    developersMissingOnDate.map(async (dev) => {
      const key = `${dev.developerId}:${logDate}`;
      if (dev.sendEmailReminders === false) {
        console.log(`[email skipped] Reminders disabled for ${dev?.name}`);
        emailStatusByKey.set(key, "SKIPPED");
        return;
      }
      if (!dev?.email) {
        console.warn(`[email skipped] Missing email for ${dev?.name}`);
        emailStatusByKey.set(key, "SKIPPED");
        return;
      }

      try {
        await sendMissingLogReminderEmail({
          toEmail: dev.email,
          userName: dev.name,
          dateLabel: logDate
        });
        console.log(`[email sent] ${dev.email} (${logDate})`);
        emailStatusByKey.set(key, "SENT");
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        console.error(`[email failed] ${dev.email}`, msg);
        emailStatusByKey.set(key, "FAILED");
      }
    })
  );
  return emailStatusByKey;
}


//llm integration flow for classifying worklog descriptions;
async function classifyEachWorklog( worklog) {

  // Clean description
  const description =
    (worklog.comment ?? "")
      .trim();

  // Count words
  const wordCount =
    description
      .split(/\s+/)
      .filter(Boolean)
      .length;

  /**
   * CASE 1:
   * No comment
   */
  if (!description) {

    return {
      status: "NO_COMMENT",

      reason:
        "Worklog comment missing.",

      flags: [
        "missing_comment"
      ]
    };
  }

  /**
   * CASE 2:
   * Too short
   */
  if (wordCount < 7) {

    return {
      status: "SUSPICIOUS",

      reason:
        "Description too short.",

      flags: [
        "poor_description"
      ]
    };
  }

  /**
   * CASE 3:
   * Medium length (7–15 words): heuristic only; LLM runs only for longer comments.
   */
  if (wordCount <= 55) {
    return {
      status: "VALID",
      reason: "Description meets minimum length; detailed LLM review runs only when comment exceeds 15 words.",
      flags: ["heuristic_ok"]
    };
  }

  /**
   * CASE 4:
   * More than 10 words — optional LLM review
   */
  if (!env.ENABLE_LANGCHAIN_LLM) {
    return {
      status: "VALID",
      reason: "LLM disabled; long comment accepted without model review.",
      flags: ["llm_skipped"]
    };
  }

  try {
    const llmResult = await categorizeDescriptionWithLlm({
      issueKey: worklog.issueKey,
      issueSummary: worklog.summary,
      issueDescription: worklog.description,
      description
    });

    return {
      status: llmResult.category === "SUSPICIOUS" ? "SUSPICIOUS" : "VALID",
      reason: llmResult.reason,
      flags: ["llm_reviewed"]
    };
  } catch (error) {
    return {
      status: "LLM_ERROR",
      reason: error instanceof Error ? error.message : String(error),
      flags: ["llm_error"]
    };
  }
}

export async function processWorklogs(jiraWorklogs = [], context = {}) {

  const results = [];

  for (const worklog of jiraWorklogs) {

    try {

      /**
       * STEP 1:
       * Classify worklog
       */
      const classification = await classifyEachWorklog(worklog);

      const logDate = worklogLogDate(worklog);
      if (!logDate) {
        console.warn(`[worklog skipped] ${worklog.worklogId}: missing started/updated date`);
        continue;
      }

      /**
       * STEP 2:
       * Create audit record
       */
      const auditRecord = {

        auditDate: logDate,

        worklogId:
          worklog.worklogId,

        issueId:
          worklog.issueId,

        issueKey:
          worklog.issueKey,

        summary:
          worklog.summary,

        description:
          worklog.description,

        authorName:
          worklog.authorName,

        authorAccountId:
          worklog.authorAccountId,

        commentText:
          worklog.comment,

        started:
          worklog.started,

        timeSpentSeconds:
          worklog.timeSpentSeconds,

        classification:
          classification.status,

        reason:
          classification.reason,

        flags:
          classification.flags,

        issuePriority: worklog.priority ?? null,
        issueCreatedAt: worklog.createdAt ?? null,
        issueUpdatedAt: worklog.updatedAt ?? null,
        issueExpectedTimeSeconds: worklog.expectedTimeSeconds ?? 0,
        issueActualTimeSpentSeconds: worklog.actualTimeSpentSeconds ?? 0,
        issueRemainingEstimateSeconds: worklog.remainingEstimateSeconds ?? 0
      };

      /**
       * STEP 3:
       * Save into DB
       */
      await saveWorklogAudit(auditRecord, worklog, context);

      /**
       * STEP 4:
       * Push response
       */
      results.push(auditRecord);

    } catch (error) {

      console.error(
        `[worklog processing failed] ${worklog.worklogId}`,
        error.message
      );
    }
  }

  return results;
}

async function maybeBackfillDeveloperJiraAccountId(dev, worklog) {
  const fromJira = worklog?.authorAccountId ? String(worklog.authorAccountId).trim() : "";
  if (!fromJira || !dev?.developerId) return;
  const existing = dev?.jiraAccountId ? String(dev.jiraAccountId).trim() : "";
  if (existing) return;
  await db.query(`UPDATE developers SET jira_account_id = $1 WHERE id = $2`, [fromJira, dev.developerId]);
  dev.jiraAccountId = fromJira;
}

async function saveWorklogAudit(auditRecord, worklog, context = {}) {
  const roster = context.developers ?? [];
  const matchedDev = findDeveloperForWorklog(roster, worklog);
  if (matchedDev) {
    await maybeBackfillDeveloperJiraAccountId(matchedDev, worklog);
  }
  const developerId = matchedDev?.developerId ?? null;

  await db.query(
    `
    INSERT INTO worklog_audits (
      run_id, project_key, project_name, developer_id,
      audit_date, worklog_id, issue_id, issue_key, summary, description,
      author_name, author_account_id, comment_text, started, time_spent_seconds,
      classification, reason, flags,
      issue_priority, issue_created_at, issue_updated_at,
      issue_expected_time_seconds, issue_actual_time_spent_seconds, issue_remaining_estimate_seconds
    )
    VALUES (
      $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18::jsonb,
      $19, $20::timestamptz, $21::timestamptz, $22, $23, $24
    )
    ON CONFLICT (worklog_id, audit_date) DO UPDATE SET
      run_id = EXCLUDED.run_id,
      project_key = EXCLUDED.project_key,
      project_name = EXCLUDED.project_name,
      developer_id = EXCLUDED.developer_id,
      summary = EXCLUDED.summary,
      description = EXCLUDED.description,
      author_name = EXCLUDED.author_name,
      author_account_id = EXCLUDED.author_account_id,
      comment_text = EXCLUDED.comment_text,
      started = EXCLUDED.started,
      time_spent_seconds = EXCLUDED.time_spent_seconds,
      classification = EXCLUDED.classification,
      reason = EXCLUDED.reason,
      flags = EXCLUDED.flags,
      issue_priority = EXCLUDED.issue_priority,
      issue_created_at = EXCLUDED.issue_created_at,
      issue_updated_at = EXCLUDED.issue_updated_at,
      issue_expected_time_seconds = EXCLUDED.issue_expected_time_seconds,
      issue_actual_time_spent_seconds = EXCLUDED.issue_actual_time_spent_seconds,
      issue_remaining_estimate_seconds = EXCLUDED.issue_remaining_estimate_seconds
  `,
    [
      context.runId ?? null,
      context.projectKey ?? null,
      context.projectName ?? context.projectKey ?? null,
      developerId,
      auditRecord.auditDate,
      String(auditRecord.worklogId),
      auditRecord.issueId ?? null,
      auditRecord.issueKey ?? null,
      auditRecord.summary ?? null,
      auditRecord.description ?? null,
      auditRecord.authorName ?? null,
      auditRecord.authorAccountId ?? null,
      auditRecord.commentText ?? null,
      auditRecord.started != null ? String(auditRecord.started) : null,
      auditRecord.timeSpentSeconds ?? null,
      auditRecord.classification,
      auditRecord.reason ?? null,
      JSON.stringify(auditRecord.flags ?? []),
      auditRecord.issuePriority ?? null,
      toPgTimestamptz(auditRecord.issueCreatedAt),
      toPgTimestamptz(auditRecord.issueUpdatedAt),
      auditRecord.issueExpectedTimeSeconds ?? null,
      auditRecord.issueActualTimeSpentSeconds ?? null,
      auditRecord.issueRemainingEstimateSeconds ?? null
    ]
  );
}

async function insertDeveloperLogsStatusRecords({
  runId,
  projectId,
  logDates = [],
  developers = [],
  jiraWorklogs = [],
  emailStatusByKey = new Map()
}) {
  if (!projectId || !developers.length || !logDates.length) return;

  const indexes = buildWorklogAuthorIndexes(jiraWorklogs);

  for (const dev of developers) {
    const jiraId = dev?.jiraAccountId ? String(dev.jiraAccountId).trim() : null;
    const userLogs = getWorklogsForDeveloper(dev, indexes);

    const logsByDate = new Map();
    for (const wl of userLogs) {
      const d = worklogLogDate(wl);
      if (!d) continue;
      if (!logsByDate.has(d)) logsByDate.set(d, []);
      logsByDate.get(d).push(wl);
    }
    if (userLogs.length > 0) {
      await maybeBackfillDeveloperJiraAccountId(dev, userLogs[0]);
    }

    for (const logDate of logDates) {
      const dayLogs = logsByDate.get(logDate) ?? [];
      const hasLogged = dayLogs.length > 0;
      const totalWorklogs = dayLogs.length;
      const totalTimeSpentSeconds = dayLogs.reduce((sum, wl) => sum + Number(wl?.timeSpentSeconds ?? 0), 0);
      const hasAnyComment = dayLogs.some((wl) => String(wl?.comment ?? "").trim().length > 0);
      const overallStatus = !hasLogged ? "NO_LOG" : hasAnyComment ? "VALID" : "NO_COMMENT";
      const emailKey = `${dev.developerId}:${logDate}`;
      /** @type {'NOT_REQUIRED' | 'SENT' | 'FAILED' | 'SKIPPED'} */
      const reminderEmailStatus = hasLogged
        ? "NOT_REQUIRED"
        : emailStatusByKey.has(emailKey)
          ? /** @type {'SENT'|'FAILED'|'SKIPPED'} */ (emailStatusByKey.get(emailKey))
          : "SKIPPED";
    

      await db.query(
        `
        INSERT INTO developer_logs_status (
          run_id, project_id, developer_id, jira_account_id, log_date,
          has_logged, reminder_email_status, total_worklogs, total_time_spent_seconds, overall_status
        )
        VALUES ($1,$2,$3,$4,$5::date,$6,$7,$8,$9,$10)
        ON CONFLICT (project_id, developer_id, log_date) DO UPDATE SET
          run_id = EXCLUDED.run_id,
          jira_account_id = EXCLUDED.jira_account_id,
          has_logged = EXCLUDED.has_logged,
          reminder_email_status = EXCLUDED.reminder_email_status,
          total_worklogs = EXCLUDED.total_worklogs,
          total_time_spent_seconds = EXCLUDED.total_time_spent_seconds,
          overall_status = EXCLUDED.overall_status
      `,
        [
          runId,
          projectId,
          dev.developerId,
          jiraId,
          logDate,
          hasLogged,
          reminderEmailStatus,
          totalWorklogs,
          totalTimeSpentSeconds,
          overallStatus
        ]
      );
    }
  }
}

export async function runDailyBatch(projectName, options = {}) {
  const projectKey = getProjectKey(projectName);
  const runInsert = await db.query(
    `INSERT INTO projects_batch_runs (project_key, status, triggered_by, since_cursor)
    VALUES ($1, 'RUNNING', $2, $3)
    RETURNING id
  `,
    [projectKey, options?.triggeredBy ?? "MANUAL", options?.sinceIso ?? null]
  );
  const runId = runInsert.rows[0].id;

  try {
    const jiraCreds = options?.jiraCredentials ?? (await loadJiraCredentialsForProject(projectKey));
    const developersFromDB = await fetchDevelopers(projectKey);
    const projectId = await getProjectIdByKey(projectKey);
    const projectDisplayName = await getProjectDisplayName(projectKey);
    console.log(options);
    
    if (!options?.sinceIso) {
      throw new Error(
        "sinceIso is required (set from projects.last_successful_sync_at before calling runDailyBatch)."
      );
    }
    const jiraWorklogs = await fetchProjectWorklogsSince(projectKey, options.sinceIso, jiraCreds);
    console.log("jiraWorklogs count:", jiraWorklogs.length);

    const logDates = collectBatchLogDates(jiraWorklogs, options?.sinceIso ?? null);
    const indexes = buildWorklogAuthorIndexes(jiraWorklogs);

    const emailTargetDate = logDates.length ? logDates[logDates.length - 1] : new Date().toISOString().slice(0, 10);
    
    const developersMissingOnTargetDay = developersFromDB.filter((dev) => {
      const dayLogs = getWorklogsForDeveloper(dev, indexes).filter((wl) => worklogLogDate(wl) === emailTargetDate);
      return dayLogs.length === 0;
    });
    console.log("developers missing on", emailTargetDate, ":", developersMissingOnTargetDay.length);

    const emailStatusByKey = await sendReminderEmails(developersMissingOnTargetDay, emailTargetDate);

    await insertDeveloperLogsStatusRecords({
      runId,
      projectId,
      logDates,
      developers: developersFromDB,
      jiraWorklogs,
      emailStatusByKey
    });
   
   
    const worklogs_processed = await processWorklogs(jiraWorklogs, {
      runId,
      projectKey,
      projectName: projectDisplayName,
      developers: developersFromDB
    });

    await db.query(
      `UPDATE projects_batch_runs
      SET status = 'SUCCESS',
          completed_at = CURRENT_TIMESTAMP,
          total_developers = $2,
          users_with_no_logs = $3,
          worklogs_processed = $4
      WHERE id = $1
    `,
      [runId, developersFromDB.length, developersMissingOnTargetDay.length, worklogs_processed.length]
    );

    console.log("[batch] total developers:", developersFromDB.length);
    console.log("[batch] users with no logs on", emailTargetDate, ":", developersMissingOnTargetDay.length);
    console.log("[batch] worklogs processed:", worklogs_processed.length);
   // console.log("[processWorklogs] results sample:", worklogs_processed.slice(0, 3));

    return {
      runId,
      projectKey,
      totalDevelopers: developersFromDB.length,
      usersWithNoLogs: developersMissingOnTargetDay.length,
      worklogsProcessed: worklogs_processed.length
    };
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    await db.query(
      `UPDATE projects_batch_runs SET status = 'FAILED', completed_at = CURRENT_TIMESTAMP, error_message = $2 WHERE id = $1`,
      [runId, msg]
    );
    throw error;
  }
}