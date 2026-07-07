import { env } from "../config/env.js";
import crypto from "node:crypto";
import { sendMissingLogReminderEmail } from "./email.service.js";
import { buildJiraCredentials, fetchProjectWorklogsSince } from "./jira.service.js";
import { db } from "./db.js";
import { categorizeDescriptionWithLlm, LLM_REVIEW_PROMPT_VERSION } from "./langchain-llm.service.js";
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


function createLlmUsageCounters() {
  return {
    llmAttempted: 0,
    llmSucceeded: 0,
    llmSkippedDeterministic: 0,
    llmSkippedCache: 0,
    llmSkippedBudget: 0,
    llmErrored: 0
  };
}

function countWords(value) {
  return String(value ?? "").trim().split(/\s+/).filter(Boolean).length;
}

function normalizeForHash(value) {
  return String(value ?? "").trim().replace(/\s+/g, " ");
}

function buildReviewHash(worklog) {
  const payload = {
    promptVersion: LLM_REVIEW_PROMPT_VERSION,
    issueKey: normalizeForHash(worklog.issueKey),
    issueSummary: normalizeForHash(worklog.summary),
    parentIssueKey: normalizeForHash(worklog.parentIssueKey),
    parentSummary: normalizeForHash(worklog.parentSummary),
    comment: normalizeForHash(worklog.comment)
  };
  return crypto.createHash("sha256").update(JSON.stringify(payload)).digest("hex");
}

function extractTerms(...values) {
  const stop = new Set(["the", "and", "for", "with", "from", "this", "that", "into", "ticket", "issue", "task", "work"]);
  const terms = new Set();
  for (const value of values) {
    for (const token of String(value ?? "").toLowerCase().match(/[a-z0-9]+/g) ?? []) {
      if (token.length >= 4 && !stop.has(token)) terms.add(token);
    }
  }
  return terms;
}

function hasContextOverlap(comment, worklog) {
  const commentTerms = extractTerms(comment);
  const contextTerms = extractTerms(worklog.issueKey, worklog.summary, worklog.description, worklog.parentIssueKey, worklog.parentSummary);
  for (const term of commentTerms) {
    if (contextTerms.has(term)) return true;
  }
  return false;
}

function hasConcreteDetail(comment) {
  const s = String(comment ?? "").toLowerCase();
  return (
    /\b(api|ui|bug|fix|fixed|test|tests|tested|validation|integration|deploy|deployment|query|schema|database|endpoint|component|review|meeting|debug|implemented|added|updated|created|resolved)\b/.test(s) ||
    /[A-Z]+-\d+/.test(String(comment ?? "")) ||
    /[\/_.-][a-z0-9]/i.test(String(comment ?? ""))
  );
}

function isGenericComment(comment) {
  const s = String(comment ?? "").trim().toLowerCase();
  return /^(worked on (the )?(task|ticket|issue|story)|fixed bug|bug fix|updates?|development work|misc work|done|completed|worked on it)\.?$/.test(s);
}

async function loadCachedLlmReview(reviewHash) {
  if (!reviewHash) return null;
  const result = await db.query(
    `
    SELECT classification, reason, flags, llm_quality_score, llm_confidence, llm_alignment,
      llm_signals, llm_model, llm_review_hash, llm_reviewed_at
    FROM worklog_audits
    WHERE llm_review_hash = $1
      AND llm_reviewed_at IS NOT NULL
      AND classification IN ('VALID', 'SUSPICIOUS')
    ORDER BY llm_reviewed_at DESC NULLS LAST, created_at DESC
    LIMIT 1
  `,
    [reviewHash]
  );
  const row = result.rows[0];
  if (!row) return null;
  return {
    status: row.classification,
    reason: row.reason ?? "Reused cached LLM review.",
    flags: Array.isArray(row.flags) ? row.flags : [],
    llmQualityScore: row.llm_quality_score,
    llmConfidence: row.llm_confidence,
    llmAlignment: row.llm_alignment,
    llmSignals: Array.isArray(row.llm_signals) ? row.llm_signals : [],
    llmModel: row.llm_model,
    llmReviewHash: row.llm_review_hash,
    llmReviewedAt: row.llm_reviewed_at,
    cached: true
  };
}

async function classifyEachWorklog(worklog, context = {}) {
  const usage = context.llmUsage ?? createLlmUsageCounters();
  const description = String(worklog.comment ?? "").trim();
  const wordCount = countWords(description);
  const reviewHash = buildReviewHash(worklog);
  const baseReview = {
    llmReviewHash: reviewHash,
    llmModel: env.OPENAI_MODEL,
    llmSignals: [],
    llmQualityScore: null,
    llmConfidence: null,
    llmAlignment: null,
    llmReviewedAt: null
  };

  if (!description) {
    usage.llmSkippedDeterministic += 1;
    return {
      ...baseReview,
      status: "NO_COMMENT",
      reason: "Worklog comment missing.",
      flags: ["missing_comment", "llm_skipped", "deterministic_no_comment"]
    };
  }

  if (wordCount < env.LLM_REVIEW_MIN_WORDS || isGenericComment(description)) {
    usage.llmSkippedDeterministic += 1;
    return {
      ...baseReview,
      status: "SUSPICIOUS",
      reason: wordCount < env.LLM_REVIEW_MIN_WORDS ? "Description too short." : "Description is too generic to review.",
      flags: ["poor_description", "llm_skipped", wordCount < env.LLM_REVIEW_MIN_WORDS ? "too_short" : "generic_comment"]
    };
  }

  const confidentHeuristic = wordCount < env.LLM_REVIEW_AMBIGUOUS_MIN_WORDS && hasConcreteDetail(description) && hasContextOverlap(description, worklog);
  if (confidentHeuristic || !env.ENABLE_LANGCHAIN_LLM) {
    usage.llmSkippedDeterministic += 1;
    const parentSignal = worklog.parentIssueKey || worklog.parentSummary ? [] : ["parent_context_unavailable"];
    return {
      ...baseReview,
      status: "VALID",
      reason: env.ENABLE_LANGCHAIN_LLM
        ? "Comment has enough specific detail and matches ticket context."
        : "LLM disabled; comment accepted by deterministic review.",
      flags: ["heuristic_ok", "llm_skipped", env.ENABLE_LANGCHAIN_LLM ? "deterministic_valid" : "llm_disabled", ...parentSignal],
      llmAlignment: hasContextOverlap(description, { issueKey: worklog.parentIssueKey, summary: worklog.parentSummary }) ? "PARENT_TICKET" : "CHILD_TICKET",
      llmSignals: ["specific_task_named", ...parentSignal]
    };
  }

  const cached = await loadCachedLlmReview(reviewHash);
  if (cached) {
    usage.llmSkippedCache += 1;
    return {
      ...cached,
      flags: [...new Set([...(cached.flags ?? []), "llm_cache_hit"])],
      llmReviewHash: reviewHash
    };
  }

  if (usage.llmAttempted >= env.LLM_REVIEW_BATCH_LIMIT) {
    usage.llmSkippedBudget += 1;
    return {
      ...baseReview,
      status: "LLM_ERROR",
      reason: "LLM review budget exhausted.",
      flags: ["llm_error", "llm_budget_exhausted"]
    };
  }

  try {
    usage.llmAttempted += 1;
    const llmResult = await categorizeDescriptionWithLlm({
      issueKey: worklog.issueKey,
      issueSummary: worklog.summary,
      issueDescription: worklog.description,
      parentIssueKey: worklog.parentIssueKey,
      parentSummary: worklog.parentSummary,
      parentDescription: worklog.parentDescription ?? "",
      timeSpentSeconds: worklog.timeSpentSeconds,
      description
    });
    usage.llmSucceeded += 1;
    return {
      status: llmResult.classification,
      reason: llmResult.reason,
      flags: ["llm_reviewed", ...(llmResult.signals ?? [])],
      llmQualityScore: llmResult.qualityScore,
      llmConfidence: llmResult.confidence,
      llmAlignment: llmResult.alignment,
      llmSignals: llmResult.signals ?? [],
      llmModel: llmResult.model ?? env.OPENAI_MODEL,
      llmReviewHash: reviewHash,
      llmReviewedAt: new Date().toISOString()
    };
  } catch (error) {
    usage.llmErrored += 1;
    return {
      ...baseReview,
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
      const classification = await classifyEachWorklog(worklog, context);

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

        parentIssueId:
          worklog.parentIssueId,

        parentIssueKey:
          worklog.parentIssueKey,

        parentSummary:
          worklog.parentSummary,

        ticketUrl:
          worklog.ticketUrl,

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

        llmQualityScore: classification.llmQualityScore ?? null,
        llmConfidence: classification.llmConfidence ?? null,
        llmAlignment: classification.llmAlignment ?? null,
        llmSignals: classification.llmSignals ?? [],
        llmModel: classification.llmModel ?? null,
        llmReviewHash: classification.llmReviewHash ?? null,
        llmReviewedAt: classification.llmReviewedAt ?? null,

        issuePriority: worklog.priority ?? null,
        issueCreatedAt: worklog.createdAt ?? null,
        issueUpdatedAt: worklog.updatedAt ?? null,
        issueExpectedTimeSeconds: worklog.expectedTimeSeconds ?? 0,
        issueOriginalEstimateSeconds: worklog.originalEstimateSeconds ?? worklog.expectedTimeSeconds ?? 0,
        issueHasOriginalEstimate: Boolean(worklog.hasOriginalEstimate ?? Number(worklog.expectedTimeSeconds ?? 0) > 0),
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
      parent_issue_id, parent_issue_key, parent_summary, ticket_url,
      author_name, author_account_id, comment_text, started, time_spent_seconds,
      classification, reason, flags,
      issue_priority, issue_created_at, issue_updated_at,
      issue_expected_time_seconds, issue_actual_time_spent_seconds, issue_remaining_estimate_seconds,
      issue_original_estimate_seconds, issue_has_original_estimate,
      llm_quality_score, llm_confidence, llm_alignment, llm_signals, llm_model, llm_review_hash, llm_reviewed_at
    )
    VALUES (
      $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22::jsonb,
      $23, $24::timestamptz, $25::timestamptz, $26, $27, $28, $29, $30,
      $31, $32, $33, $34::jsonb, $35, $36, $37::timestamptz
    )
    ON CONFLICT (worklog_id, audit_date) DO UPDATE SET
      run_id = EXCLUDED.run_id,
      project_key = EXCLUDED.project_key,
      project_name = EXCLUDED.project_name,
      developer_id = EXCLUDED.developer_id,
      summary = EXCLUDED.summary,
      description = EXCLUDED.description,
      parent_issue_id = EXCLUDED.parent_issue_id,
      parent_issue_key = EXCLUDED.parent_issue_key,
      parent_summary = EXCLUDED.parent_summary,
      ticket_url = EXCLUDED.ticket_url,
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
      issue_remaining_estimate_seconds = EXCLUDED.issue_remaining_estimate_seconds,
      issue_original_estimate_seconds = EXCLUDED.issue_original_estimate_seconds,
      issue_has_original_estimate = EXCLUDED.issue_has_original_estimate,
      llm_quality_score = EXCLUDED.llm_quality_score,
      llm_confidence = EXCLUDED.llm_confidence,
      llm_alignment = EXCLUDED.llm_alignment,
      llm_signals = EXCLUDED.llm_signals,
      llm_model = EXCLUDED.llm_model,
      llm_review_hash = EXCLUDED.llm_review_hash,
      llm_reviewed_at = EXCLUDED.llm_reviewed_at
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
      auditRecord.parentIssueId ?? null,
      auditRecord.parentIssueKey ?? null,
      auditRecord.parentSummary ?? null,
      auditRecord.ticketUrl ?? null,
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
      auditRecord.issueRemainingEstimateSeconds ?? null,
      auditRecord.issueOriginalEstimateSeconds ?? auditRecord.issueExpectedTimeSeconds ?? null,
      Boolean(auditRecord.issueHasOriginalEstimate ?? Number(auditRecord.issueExpectedTimeSeconds ?? 0) > 0),
      auditRecord.llmQualityScore ?? null,
      auditRecord.llmConfidence ?? null,
      auditRecord.llmAlignment ?? null,
      JSON.stringify(auditRecord.llmSignals ?? []),
      auditRecord.llmModel ?? null,
      auditRecord.llmReviewHash ?? null,
      toPgTimestamptz(auditRecord.llmReviewedAt)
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
   
   
    const llmUsage = createLlmUsageCounters();
    const worklogs_processed = await processWorklogs(jiraWorklogs, {
      runId,
      projectKey,
      projectName: projectDisplayName,
      developers: developersFromDB,
      llmUsage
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
    console.log("[batch] llm review usage:", llmUsage);
   // console.log("[processWorklogs] results sample:", worklogs_processed.slice(0, 3));

    return {
      runId,
      projectKey,
      totalDevelopers: developersFromDB.length,
      usersWithNoLogs: developersMissingOnTargetDay.length,
      worklogsProcessed: worklogs_processed.length,
      llmUsage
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