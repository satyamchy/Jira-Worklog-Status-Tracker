/**
 * Match roster developers to Jira worklogs using:
 * 1. Jira account ID (developers.jira_account_id ↔ worklog authorAccountId)
 * 2. Display name (users.name / developers.name ↔ worklog authorName)
 * 3. Email (optional, when present on both sides)
 */

export function normalizePersonKey(value) {
  return String(value ?? "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
}

export function normalizeEmail(value) {
  const e = String(value ?? "").trim().toLowerCase();
  return e.includes("@") ? e : "";
}

/** @param {Array<{ authorAccountId?: string, authorName?: string, authorEmail?: string }>} jiraWorklogs */
export function buildWorklogAuthorIndexes(jiraWorklogs) {
  const byAccountId = new Map();
  const byAuthorName = new Map();
  const byAuthorEmail = new Map();

  for (const wl of jiraWorklogs) {
    const id = wl?.authorAccountId ? String(wl.authorAccountId).trim() : "";
    if (id) {
      if (!byAccountId.has(id)) byAccountId.set(id, []);
      byAccountId.get(id).push(wl);
    }
    const nameKey = normalizePersonKey(wl?.authorName);
    if (nameKey) {
      if (!byAuthorName.has(nameKey)) byAuthorName.set(nameKey, []);
      byAuthorName.get(nameKey).push(wl);
    }
    const emailKey = normalizeEmail(wl?.authorEmail);
    if (emailKey) {
      if (!byAuthorEmail.has(emailKey)) byAuthorEmail.set(emailKey, []);
      byAuthorEmail.get(emailKey).push(wl);
    }
  }

  return { byAccountId, byAuthorName, byAuthorEmail };
}

/**
 * @param {{ jiraAccountId?: string, name?: string, email?: string }} dev
 */
export function getWorklogsForDeveloper(dev, indexes) {
  const jiraId = dev?.jiraAccountId ? String(dev.jiraAccountId).trim() : "";
  if (jiraId && indexes.byAccountId.has(jiraId)) {
    return indexes.byAccountId.get(jiraId);
  }
  const nameKey = normalizePersonKey(dev?.name);
  if (nameKey && indexes.byAuthorName.has(nameKey)) {
    return indexes.byAuthorName.get(nameKey);
  }
  const emailKey = normalizeEmail(dev?.email);
  if (emailKey && indexes.byAuthorEmail.has(emailKey)) {
    return indexes.byAuthorEmail.get(emailKey);
  }
  return [];
}

export function developerHasLogged(dev, indexes) {
  return getWorklogsForDeveloper(dev, indexes).length > 0;
}

/** Find roster row that owns this Jira worklog (for storing developer_id on audits). */
export function findDeveloperForWorklog(developers, worklog) {
  if (!worklog || !developers?.length) return null;
  const indexes = buildWorklogAuthorIndexes([worklog]);
  for (const dev of developers) {
    if (developerHasLogged(dev, indexes)) return dev;
  }
  return null;
}
