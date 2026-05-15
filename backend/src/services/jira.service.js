import { env } from "../config/env.js";

/** @typedef {{ baseUrl: string; email: string; apiToken: string }} JiraCredentials */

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
  return (await response.json());
}

function extractCommentText(comment) {
  if (!comment) return "";
  if (typeof comment === "string") return comment;
  const anyComment = comment;
  const lines = [];
  for (const node of anyComment.content ?? []) {
    for (const child of node.content ?? []) {
      if (child.text) lines.push(child.text);
    }
  }
  return lines.join(" ").trim();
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

/**
 * Fetch issues updated in the last ~5 days for a dynamic project key.
 * @param {string} projectKey
 * @param {number} [maxResults]
 * @param {JiraCredentials | null} [creds]
 */
export async function fetchProjectIssuesLast1d(projectKey, maxResults = 100, creds = null) {
  const safeProjectKey = projectKey.trim().toUpperCase();
  if (!safeProjectKey) {
    throw new Error("projectKey is required.");
  }
  const jql = encodeURIComponent(`project = "${safeProjectKey}" AND updated >= -5d ORDER BY updated DESC`);
  const fields = [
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
    "priority"
  ].join(",");
  console.log(`Fetching Jira issues with JQL: ${decodeURIComponent(jql)}`);
  const path =
    `/rest/api/3/search/jql?jql=${jql}` + `&maxResults=${maxResults}` + `&fields=${fields}`;
  const data = await jiraGet(path, creds);
  console.log("Fetched Jira issues: ", data.total);
  const issues = data.issues ?? [];
  const formattedIssues = issues.map((issue) => {
    const issueFields = issue.fields;
    return {
      issueId: issue.id,
      issueKey: issue.key,
      summary: issueFields.summary ?? "",
      description: toSingleLine(extractRichTextValue(issueFields.description)),
      assignee: {
        name: issueFields.assignee?.displayName ?? null,
        accountId: issueFields.assignee?.accountId ?? null
      },
      status: issueFields.status?.name ?? null,
      priority: issueFields.priority?.name ?? null,
      createdAt: issueFields.created,
      updatedAt: issueFields.updated,
      expectedTimeSeconds: issueFields.timeoriginalestimate ?? 0,
      actualTimeSpentSeconds: issueFields.timespent ?? 0,
      remainingEstimateSeconds: issueFields.timeestimate ?? 0,
      worklogs: (issueFields.worklog?.worklogs ?? []).map((log) => ({
        worklogId: log.id,
        author: log.author?.displayName ?? null,
        authorAccountId: log.author?.accountId ?? null,
        started: log.started,
        updatedAt: log.updated ?? null,
        timeSpentSeconds: log.timeSpentSeconds ?? 0,
        comment:
          typeof log.comment === "string" ? log.comment : toSingleLine(extractRichTextValue(log.comment))
      }))
    };
  });
  return formattedIssues;
}

function isWithinLast24Hours(dateString) {
  if (!dateString) return false;
  const timestamp = new Date(dateString).getTime();
  if (Number.isNaN(timestamp)) return false;
  const diff = Date.now() - timestamp;
  return diff <= 24*6 * 60 * 60 * 1000;
}

/**
 * @param {string} projectKey
 * @param {JiraCredentials | null} [creds]
 */
export async function fetchProjectWorklogsLast1d(projectKey, creds = null) {
  const issues = await fetchProjectIssuesLast1d(projectKey, 100, creds);
  const todaysLogs = [];
  for (const issue of issues) {
    if (!issue.worklogs || !issue.worklogs.length) continue;
    for (const worklog of issue.worklogs) {
      if (!worklog.authorAccountId) continue;
      if (!isWithinLast24Hours(worklog.started)) continue;
      todaysLogs.push({
        issueId: issue.issueId,
        issueKey: issue.issueKey,
        summary: issue.summary || "",
        description: issue.description || "",
        status: issue.status || "",
        assigneeName: issue.assignee?.name || "",
        assigneeAccountId: issue.assignee?.accountId || "",
        
        priority: issue.priority || "",
        createdAt: issue.createdAt || "",
        updatedAt: issue.updatedAt || "",
       expectedTimeSeconds: issue.expectedTimeSeconds || 0,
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
  return todaysLogs;
}

function formatJiraJqlDate(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) {
    throw new Error("Invalid since timestamp");
  }
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}

/**
 * @param {string} projectKey
 * @param {string} sinceIso
 * @param {number} [maxResults]
 * @param {JiraCredentials | null} [creds]
 */
export async function fetchProjectIssuesSince(projectKey, sinceIso, maxResults = 100, creds = null) {
  const safeProjectKey = projectKey.trim().toUpperCase();
  if (!safeProjectKey) {
    throw new Error("projectKey is required.");
  }
  const sinceJql = formatJiraJqlDate(sinceIso);
  const jql = encodeURIComponent(`project = "${safeProjectKey}" AND updated >= "${sinceJql}" ORDER BY updated DESC`);
  const fields = [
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
    "priority"
  ].join(",");
  console.log(`Fetching Jira issues with JQL: ${decodeURIComponent(jql)}`);
  const path =
    `/rest/api/3/search/jql?jql=${jql}` + `&maxResults=${maxResults}` + `&fields=${fields}`;
  const data = await jiraGet(path, creds);
  console.log("Fetched Jira issues: ", data[0]);
  const issues = data.issues ?? [];
  return issues.map((issue) => {
    const issueFields = issue.fields;
    return {
      issueId: issue.id,
      issueKey: issue.key,
      summary: issueFields.summary ?? "",
      description: toSingleLine(extractRichTextValue(issueFields.description)),
      assignee: {
        name: issueFields.assignee?.displayName ?? null,
        accountId: issueFields.assignee?.accountId ?? null
      },
      status: issueFields.status?.name ?? null,
      priority: issueFields.priority?.name ?? null,
      createdAt: issueFields.created,
      updatedAt: issueFields.updated,
      expectedTimeSeconds: issueFields.timeoriginalestimate ?? 0,
      actualTimeSpentSeconds: issueFields.timespent ?? 0,
      remainingEstimateSeconds: issueFields.timeestimate ?? 0,
      worklogs: (issueFields.worklog?.worklogs ?? []).map((log) => ({
        worklogId: log.id,
        author: log.author?.displayName ?? null,
        authorAccountId: log.author?.accountId ?? null,
        started: log.started,
        updatedAt: log.updated ?? null,
        timeSpentSeconds: log.timeSpentSeconds ?? 0,
        comment:
          typeof log.comment === "string" ? log.comment : toSingleLine(extractRichTextValue(log.comment))
      }))
    };
  });
}

function isAfterOrEqual(dateString, sinceIso) {
  if (!dateString) return false;
  const t = new Date(dateString).getTime();
  const s = new Date(sinceIso).getTime();
  if (Number.isNaN(t) || Number.isNaN(s)) return false;
  return t >= s;
}

/**
 * @param {string} projectKey
 * @param {string} sinceIso
 * @param {JiraCredentials | null} [creds]
 */
export async function fetchProjectWorklogsSince(projectKey, sinceIso, creds = null) {
  const issues = await fetchProjectIssuesSince(projectKey, sinceIso, 100, creds);
  const logs = [];
  for (const issue of issues) {
    if (!issue.worklogs || !issue.worklogs.length) continue;
    for (const worklog of issue.worklogs) {
      if (!worklog.authorAccountId) continue;
      if (!isAfterOrEqual(worklog.started, sinceIso)) continue;
      logs.push({
        issueId: issue.issueId,
        issueKey: issue.issueKey,
        summary: issue.summary || "",
        description: issue.description || "",
        status: issue.status || "",
        assigneeName: issue.assignee?.name || "",
        assigneeAccountId: issue.assignee?.accountId || "",

        priority: issue.priority || "",
        createdAt: issue.createdAt || "",
        updatedAt: issue.updatedAt || "",
       expectedTimeSeconds: issue.expectedTimeSeconds || 0,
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
 * @param {number} [startAt]
 * @param {number} [maxResults]
 * @param {JiraCredentials | null} [creds]
 */
export async function fetchAllProjects(startAt = 0, maxResults = 100, creds = null) {
  try {
  const path = `/rest/api/3/project/search`;
  console.log("credentials for fetching all projects:", creds?.email);
  const data = await jiraGet(path, creds);
  console.log("Fetched Jira projects: ", data);
  return {
    total: data.total,
    projects: data.values.map((project) => ({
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
    throw error;

  }
}
