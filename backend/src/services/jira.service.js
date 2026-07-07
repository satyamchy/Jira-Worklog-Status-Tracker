import { env } from "../config/env.js";

/** @typedef {{ baseUrl: string; email: string; apiToken: string }} JiraCredentials */

/** Issues per page when searching Jira (paginated via nextPageToken). */
export const JIRA_SEARCH_PAGE_SIZE = 200;

/** Worklogs per page when fetching issue worklog endpoint. */
const JIRA_WORKLOG_PAGE_SIZE = 100;

/** Comments per page when fetching issue comments endpoint. */
const JIRA_COMMENT_PAGE_SIZE = 100;

const ISSUE_SEARCH_FIELDS = [
  "summary",
  "description",
  "assignee",
  "status",
  "created",
  "updated",
  "worklog",
  "timespent",
  "timeestimate",
  "timeoriginalestimate",
  "priority",
  "parent"
].join(",");

const ISSUE_DETAIL_FIELDS = [
  "summary",
  "description",
  "assignee",
  "reporter",
  "status",
  "created",
  "updated",
  "timespent",
  "timeestimate",
  "timeoriginalestimate",
  "priority",
  "parent"
].join(",");

export function normalizeJiraBaseUrl(url) {
  if (!url || typeof url !== "string") return "";
  let u = url.trim();
  if (!u) return "";
  while (u.endsWith("/")) u = u.slice(0, -1);
  return u;
}

export function buildJiraCredentials(jiraUrl, jiraEmail, jiraApiToken) {
  const baseUrl = normalizeJiraBaseUrl(jiraUrl);
  const email = (jiraEmail ?? "").trim();
  const apiToken = (jiraApiToken ?? "").trim();
  if (!baseUrl || !email || !apiToken) {
    throw new Error("Jira URL, email, and API token are required.");
  }
  return { baseUrl, email, apiToken };
}

export function getJiraCredentialsFromEnv() {
  try {
    return buildJiraCredentials(env.JIRA_BASE_URL, env.JIRA_EMAIL, env.JIRA_API_TOKEN);
  } catch {
    return null;
  }
}

/** @param {JiraCredentials | null} creds */
function resolveCredentials(creds) {
  if (creds) return creds;
  const fromEnv = getJiraCredentialsFromEnv();
  if (fromEnv) return fromEnv;
  throw new Error("No Jira credentials: configure per-project URL/email/token or set JIRA_* env vars.");
}

function basicAuthHeader(creds) {
  const token = Buffer.from(`${creds.email}:${creds.apiToken}`).toString("base64");
  return `Basic ${token}`;
}

/** @param {JiraCredentials | null} creds */
async function jiraGet(path, creds) {
  const c = resolveCredentials(creds);
  const response = await fetch(`${c.baseUrl}${path}`, {
    method: "GET",
    headers: {
      Authorization: basicAuthHeader(c),
      Accept: "application/json"
    }
  });
  if (!response.ok) {
    const body = await response.text();
    throw new Error(`Jira GET failed (${response.status}): ${body}`);
  }
  return await response.json();
}

function extractRichTextValue(node) {
  if (!node || typeof node !== "object") return "";
  const typedNode = node;
  if (typedNode.type === "text") {
    return typedNode.text ?? "";
  }
  if (typedNode.type === "hardBreak") {
    return "\n";
  }
  if (Array.isArray(typedNode.content)) {
    return typedNode.content.map((child) => extractRichTextValue(child)).join("");
  }
  return "";
}

function toSingleLine(value) {
  return value.replace(/\n/g, " ").trim();
}

function mapParentIssue(parent) {
  if (!parent || typeof parent !== "object") {
    return {
      parentIssueId: null,
      parentIssueKey: null,
      parentSummary: null
    };
  }
  return {
    parentIssueId: parent.id ?? null,
    parentIssueKey: parent.key ?? null,
    parentSummary: parent.fields?.summary ?? null
  };
}

function mapRawWorklog(log) {
  return {
    worklogId: log.id,
    author: log.author?.displayName ?? null,
    authorAccountId: log.author?.accountId ?? null,
    started: log.started,
    updatedAt: log.updated ?? null,
    timeSpentSeconds: log.timeSpentSeconds ?? 0,
    comment: typeof log.comment === "string" ? log.comment : toSingleLine(extractRichTextValue(log.comment))
  };
}

/** Normalize a Jira search API issue into our internal issue shape. */
function formatIssueFromSearch(issue) {
  const issueFields = issue.fields;
  const parent = mapParentIssue(issueFields.parent);
  return {
    issueId: issue.id,
    issueKey: issue.key,
    summary: issueFields.summary ?? "",
    description: toSingleLine(extractRichTextValue(issueFields.description)),
    ...parent,
    assignee: {
      name: issueFields.assignee?.displayName ?? null,
      accountId: issueFields.assignee?.accountId ?? null
    },
    status: issueFields.status?.name ?? null,
    priority: issueFields.priority?.name ?? null,
    createdAt: issueFields.created,
    updatedAt: issueFields.updated,
    expectedTimeSeconds: issueFields.timeoriginalestimate ?? 0,
    originalEstimateSeconds: issueFields.timeoriginalestimate ?? 0,
    hasOriginalEstimate: Number(issueFields.timeoriginalestimate ?? 0) > 0,
    actualTimeSpentSeconds: issueFields.timespent ?? 0,
    remainingEstimateSeconds: issueFields.timeestimate ?? 0,
    worklogs: (issueFields.worklog?.worklogs ?? []).map(mapRawWorklog),
    worklogTotal: issueFields.worklog?.total ?? (issueFields.worklog?.worklogs ?? []).length
  };
}

function formatIssueDetail(issue, creds = null) {
  const issueFields = issue.fields ?? {};
  const parent = mapParentIssue(issueFields.parent);
  return {
    issueId: issue.id,
    issueKey: issue.key,
    summary: issueFields.summary ?? "",
    description: extractRichTextValue(issueFields.description).trim(),
    status: issueFields.status?.name ?? null,
    priority: issueFields.priority?.name ?? null,
    createdAt: issueFields.created ?? null,
    updatedAt: issueFields.updated ?? null,
    expectedTimeSeconds: issueFields.timeoriginalestimate ?? 0,
    originalEstimateSeconds: issueFields.timeoriginalestimate ?? 0,
    hasOriginalEstimate: Number(issueFields.timeoriginalestimate ?? 0) > 0,
    actualTimeSpentSeconds: issueFields.timespent ?? 0,
    remainingEstimateSeconds: issueFields.timeestimate ?? 0,
    assigneeName: issueFields.assignee?.displayName ?? null,
    assigneeAccountId: issueFields.assignee?.accountId ?? null,
    reporterName: issueFields.reporter?.displayName ?? null,
    reporterAccountId: issueFields.reporter?.accountId ?? null,
    ...parent,
    ticketUrl: buildJiraIssueUrl(creds, issue.key)
  };
}

function mapRawComment(comment) {
  return {
    id: comment.id,
    authorName: comment.author?.displayName ?? "",
    authorAccountId: comment.author?.accountId ?? "",
    body: typeof comment.body === "string" ? comment.body : extractRichTextValue(comment.body).trim(),
    created: comment.created ?? null,
    updated: comment.updated ?? null
  };
}

export function buildJiraIssueUrl(creds, issueKey) {
  const key = (issueKey ?? "").trim();
  const baseUrl = normalizeJiraBaseUrl(creds?.baseUrl ?? "");
  if (!baseUrl || !key) return "";
  return `${baseUrl}/browse/${encodeURIComponent(key)}`;
}

function formatJiraJqlDate(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) {
    throw new Error("Invalid since timestamp");
  }
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}

function buildUpdatedSinceJql(projectKey, sinceIso) {
  const safeProjectKey = projectKey.trim().toUpperCase();
  if (!safeProjectKey) {
    throw new Error("projectKey is required.");
  }
  const sinceJql = formatJiraJqlDate(sinceIso);
  return encodeURIComponent(`project = "${safeProjectKey}" AND updated >= "${sinceJql}" ORDER BY updated DESC`);
}

/**
 * Fetch one page of issues from Jira search/jql.
 * @param {string} encodedJql
 * @param {{ nextPageToken?: string; maxResults?: number }} [opts]
 * @param {JiraCredentials | null} [creds]
 */
async function searchProjectIssuesPage(encodedJql, opts = {}, creds = null) {
  const maxResults = opts.maxResults ?? JIRA_SEARCH_PAGE_SIZE;
  let path = `/rest/api/3/search/jql?jql=${encodedJql}&maxResults=${maxResults}&fields=${ISSUE_SEARCH_FIELDS}`;
  if (opts.nextPageToken) {
    path += `&nextPageToken=${encodeURIComponent(opts.nextPageToken)}`;
  }
  return jiraGet(path, creds);
}

/**
 * Fetch all issues for a project updated since `sinceIso`, following nextPageToken until done.
 * @param {string} projectKey
 * @param {string} sinceIso
 * @param {JiraCredentials | null} [creds]
 */
export async function fetchAllProjectIssuesSince(projectKey, sinceIso, creds = null) {
  const encodedJql = buildUpdatedSinceJql(projectKey, sinceIso);
  console.log(`[jira] Fetching issues with JQL: ${decodeURIComponent(encodedJql)}`);

  const allIssues = [];
  let nextPageToken;
  let page = 0;

  do {
    page += 1;
    const data = await searchProjectIssuesPage(encodedJql, { nextPageToken }, creds);
    const batch = data.issues ?? [];
    allIssues.push(...batch.map(formatIssueFromSearch));
    console.log(`[jira] Issue search page ${page}: ${batch.length} issues (${allIssues.length} total so far)`);
    nextPageToken = data.nextPageToken;
  } while (nextPageToken);

  console.log(`[jira] Fetched ${allIssues.length} issues total for ${projectKey.trim().toUpperCase()}`);
  return allIssues;
}

/**
 * Fetch every worklog on an issue (search results often truncate embedded worklogs).
 * @param {string} issueId
 * @param {JiraCredentials | null} [creds]
 */
export async function fetchIssueWorklogsAll(issueId, creds = null) {
  const worklogs = [];
  let startAt = 0;

  while (true) {
    const path = `/rest/api/3/issue/${issueId}/worklog?startAt=${startAt}&maxResults=${JIRA_WORKLOG_PAGE_SIZE}`;
    const data = await jiraGet(path, creds);
    const batch = data.worklogs ?? [];
    worklogs.push(...batch.map(mapRawWorklog));
    const total = data.total ?? worklogs.length;
    startAt += batch.length;
    if (startAt >= total || batch.length === 0) break;
  }

  return worklogs;
}

/**
 * Fetch one issue's current detail from Jira for review-time hydration.
 * @param {string} issueIdOrKey
 * @param {JiraCredentials | null} [creds]
 */
export async function fetchIssueDetail(issueIdOrKey, creds = null) {
  const safeIssue = String(issueIdOrKey ?? "").trim();
  if (!safeIssue) {
    throw new Error("issueIdOrKey is required.");
  }
  const data = await jiraGet(`/rest/api/3/issue/${encodeURIComponent(safeIssue)}?fields=${ISSUE_DETAIL_FIELDS}`, creds);
  return formatIssueDetail(data, resolveCredentials(creds));
}

/**
 * Fetch every comment on an issue for review-time hydration.
 * @param {string} issueIdOrKey
 * @param {JiraCredentials | null} [creds]
 */
export async function fetchIssueCommentsAll(issueIdOrKey, creds = null) {
  const safeIssue = String(issueIdOrKey ?? "").trim();
  if (!safeIssue) {
    throw new Error("issueIdOrKey is required.");
  }
  const comments = [];
  let startAt = 0;

  while (true) {
    const path = `/rest/api/3/issue/${encodeURIComponent(safeIssue)}/comment?startAt=${startAt}&maxResults=${JIRA_COMMENT_PAGE_SIZE}`;
    const data = await jiraGet(path, creds);
    const batch = data.comments ?? [];
    comments.push(...batch.map(mapRawComment));
    const total = data.total ?? comments.length;
    startAt += batch.length;
    if (startAt >= total || batch.length === 0) break;
  }

  return comments;
}

/**
 * Ensure an issue has the full worklog list (paginate when Jira truncated the embed).
 * @param {{ issueId: string; worklogs: unknown[]; worklogTotal?: number }} issue
 * @param {JiraCredentials | null} [creds]
 */
async function resolveIssueWorklogs(issue, creds) {
  const embedded = issue.worklogs ?? [];
  const total = issue.worklogTotal ?? embedded.length;
  if (total > embedded.length) {
    return fetchIssueWorklogsAll(issue.issueId, creds);
  }
  return embedded;
}

function isAfterOrEqual(dateString, sinceIso) {
  if (!dateString) return false;
  const t = new Date(dateString).getTime();
  const s = new Date(sinceIso).getTime();
  if (Number.isNaN(t) || Number.isNaN(s)) return false;
  return t >= s;
}

/**
 * Flatten issues + worklogs into batch worklog rows, filtered by sinceIso.
 * @param {Awaited<ReturnType<typeof fetchAllProjectIssuesSince>>} issues
 * @param {string} sinceIso
 * @param {JiraCredentials | null} [creds]
 */
async function flattenIssuesToWorklogs(issues, sinceIso, creds) {
  const logs = [];

  for (const issue of issues) {
    const worklogs = await resolveIssueWorklogs(issue, creds);
    if (!worklogs.length) continue;

    for (const worklog of worklogs) {
      if (!worklog.authorAccountId) continue;
      if (!isAfterOrEqual(worklog.started, sinceIso)) continue;

      logs.push({
        issueId: issue.issueId,
        issueKey: issue.issueKey,
        summary: issue.summary || "",
        description: issue.description || "",
        parentIssueId: issue.parentIssueId || null,
        parentIssueKey: issue.parentIssueKey || null,
        parentSummary: issue.parentSummary || null,
        ticketUrl: buildJiraIssueUrl(creds, issue.issueKey),
        status: issue.status || "",
        assigneeName: issue.assignee?.name || "",
        assigneeAccountId: issue.assignee?.accountId || "",
        priority: issue.priority || "",
        createdAt: issue.createdAt || "",
        updatedAt: issue.updatedAt || "",
        expectedTimeSeconds: issue.expectedTimeSeconds || 0,
        originalEstimateSeconds: issue.originalEstimateSeconds || 0,
        hasOriginalEstimate: Boolean(issue.hasOriginalEstimate),
        actualTimeSpentSeconds: issue.actualTimeSpentSeconds || 0,
        remainingEstimateSeconds: issue.remainingEstimateSeconds || 0,
        worklogId: worklog.worklogId,
        authorName: worklog.author || "",
        authorAccountId: worklog.authorAccountId,
        started: worklog.started,
        updatedAt: worklog.updatedAt ?? issue.updatedAt ?? null,
        timeSpentSeconds: worklog.timeSpentSeconds || 0,
        comment: (worklog.comment || "").trim()
      });
    }
  }

  return logs;
}

/**
 * Primary sync entry: fetch worklogs for a project since last_successful_sync_at (ISO).
 * @param {string} projectKey
 * @param {string} sinceIso
 * @param {JiraCredentials | null} [creds]
 */
export async function fetchProjectWorklogsSince(projectKey, sinceIso, creds = null) {
  if (!sinceIso || !String(sinceIso).trim()) {
    throw new Error("sinceIso is required for sync (use projects.last_successful_sync_at).");
  }
  const issues = await fetchAllProjectIssuesSince(projectKey, sinceIso, creds);
  const logs = await flattenIssuesToWorklogs(issues, sinceIso, creds);
  console.log(`[jira] ${logs.length} worklogs after since ${sinceIso}`);
  return logs;
}

/** @deprecated Debug / legacy — prefer fetchProjectWorklogsSince with sinceIso from DB. */
export async function fetchProjectIssuesSince(projectKey, sinceIso, maxResults = JIRA_SEARCH_PAGE_SIZE, creds = null) {
  const encodedJql = buildUpdatedSinceJql(projectKey, sinceIso);
  const data = await searchProjectIssuesPage(encodedJql, { maxResults }, creds);
  return (data.issues ?? []).map(formatIssueFromSearch);
}

/** @deprecated Debug only — uses fixed -31d JQL window. */
export async function fetchProjectIssuesLast1d(projectKey, maxResults = JIRA_SEARCH_PAGE_SIZE, creds = null) {
  const safeProjectKey = projectKey.trim().toUpperCase();
  if (!safeProjectKey) {
    throw new Error("projectKey is required.");
  }
  const jql = encodeURIComponent(`project = "${safeProjectKey}" AND updated >= -31d ORDER BY updated DESC`);
  const data = await searchProjectIssuesPage(jql, { maxResults }, creds);
  return (data.issues ?? []).map(formatIssueFromSearch);
}

/** @deprecated Debug only — use fetchProjectWorklogsSince in batch sync. */
export async function fetchProjectWorklogsLast1d(projectKey, creds = null) {
  const oneMonthAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
  return fetchProjectWorklogsSince(projectKey, oneMonthAgo, creds);
}

/**
 * @param {string} projectKey
 * @param {JiraCredentials | null} [creds]
 */
export async function checkProjectExists(projectKey, creds = null) {
  const safeProjectKey = projectKey.trim().toUpperCase();
  if (!safeProjectKey) {
    throw new Error("projectKey is required.");
  }
  try {
    const path = `/rest/api/3/project/${safeProjectKey}`;
    const data = await jiraGet(path, creds);
    return {
      success: true,
      exists: true,
      project: {
        id: data.id,
        key: data.key,
        name: data.name
      }
    };
  } catch (error) {
    console.error("Error fetching Jira project details:", error);
    const errorMessage = error instanceof Error ? error.message : String(error);
    if (errorMessage.includes("(404)")) {
      return {
        success: true,
        exists: false,
        message: `Project '${safeProjectKey}' does not exist in Jira`
      };
    }
    return {
      success: false,
      exists: false,
      message: "Failed to connect to Jira",
      error: errorMessage
    };
  }
}

/**
 * @param {JiraCredentials | null} [creds]
 */
export async function fetchAllProjects(_startAt = 0, _maxResults = 100, creds = null) {
  try {
    const path = `/rest/api/3/project/search`;
    const data = await jiraGet(path, creds);
    return {
      total: data.total,
      projects: (data.values ?? []).map((project) => ({
        id: project.id,
        key: project.key,
        name: project.name,
        type: project.projectTypeKey
      }))
    };
  } catch (error) {
    console.error("Error fetching Jira projects:", error);
    return {
      total: 0,
      projects: [],
      error: error instanceof Error ? error.message : String(error)
    };
  }
}
