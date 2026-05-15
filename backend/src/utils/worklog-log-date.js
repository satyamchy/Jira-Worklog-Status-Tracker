/**
 * Calendar date (YYYY-MM-DD) for when the worklog was logged in Jira.
 * Prefers worklog `started`, then worklog/issue `updatedAt`.
 */
export function worklogLogDate(worklog) {
  const raw = worklog?.started ?? worklog?.updatedAt ?? worklog?.updated ?? null;
  if (raw == null || raw === "") return null;

  const s = String(raw).trim();
  const prefix = s.match(/^(\d{4}-\d{2}-\d{2})/);
  if (prefix) return prefix[1];

  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return null;
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/** Inclusive list of YYYY-MM-DD from `fromDate` through `toDate`. */
export function listDatesInclusive(fromDate, toDate) {
  const from = String(fromDate ?? "").slice(0, 10);
  const to = String(toDate ?? "").slice(0, 10);
  if (!from || !to || from > to) return [];

  const out = [];
  const cur = new Date(`${from}T12:00:00`);
  const end = new Date(`${to}T12:00:00`);
  while (cur <= end) {
    const y = cur.getFullYear();
    const m = String(cur.getMonth() + 1).padStart(2, "0");
    const d = String(cur.getDate()).padStart(2, "0");
    out.push(`${y}-${m}-${d}`);
    cur.setDate(cur.getDate() + 1);
  }
  return out;
}

/** Union of explicit range and dates present on fetched worklogs. */
export function collectBatchLogDates(jiraWorklogs, sinceIso) {
  const dates = new Set();
  for (const wl of jiraWorklogs) {
    const d = worklogLogDate(wl);
    if (d) dates.add(d);
  }

  const today = new Date().toISOString().slice(0, 10);
  if (sinceIso) {
    const from =
      worklogLogDate({ started: sinceIso }) ?? String(sinceIso).trim().slice(0, 10);
    if (from) {
      for (const d of listDatesInclusive(from, today)) dates.add(d);
    }
  } else if (dates.size === 0) {
    dates.add(today);
  }

  return [...dates].sort();
}
