import { apiClient } from "../services/apiClient";

type RemindersApiRow = {
  id: number;
  developerId: number | null;
  jiraAccountId: string | null;
  userName: string;
  email: string | null;
  projectName: string;
  runDate: string;
  emailSent: boolean;
  createdAt: string;
};

type WorklogApiRow = {
  id: number;
  auditDate: string;
  worklogId: string;
  issueId: string | null;
  issueKey: string | null;
  summary: string | null;
  description: string | null;
  authorName: string | null;
  authorAccountId: string | null;
  commentText: string | null;
  started: string | null;
  timeSpentSeconds: number | null;
  classification: string;
  reason: string | null;
  flags: string[] | null;
  projectKey: string | null;
  projectName: string | null;
  issuePriority: string | null;
  issueCreatedAt: string | null;
  issueUpdatedAt: string | null;
  issueExpectedTimeSeconds: number | null;
  issueActualTimeSpentSeconds: number | null;
  issueRemainingEstimateSeconds: number | null;
  developerId: number | null;
  matchedDeveloperName: string | null;
  createdAt: string;
};

type MissingLogApiRow = {
  id: number;
  runId: number;
  projectKey: string;
  runDate: string;
  developerId: number | null;
  jiraAccountId: string | null;
  userName: string;
  email: string | null;
  hasLogged: boolean;
  emailStatus: "NOT_REQUIRED" | "SENT" | "FAILED";
  createdAt: string;
};

function axiosMessage(err: unknown): string {
  if (err && typeof err === "object" && "response" in err) {
    const r = err as { response?: { data?: { message?: string } } };
    const m = r.response?.data?.message;
    if (typeof m === "string") return m;
  }
  if (err instanceof Error) return err.message;
  return "Request failed";
}

export type ReminderNotification = {
  id: string;
  developerId: string | null;
  jiraAccountId: string;
  userName: string;
  email: string;
  projectName: string;
  runDate: string;
  emailSent: boolean;
  createdAt: string;
};

export type WorklogNotification = {
  id: string;
  auditDate: string;
  worklogId: string;
  issueKey: string;
  summary: string;
  description: string;
  authorName: string;
  authorAccountId: string;
  commentText: string;
  started: string;
  timeSpentSeconds: number;
  classification: string;
  reason: string;
  flags: string[];
  projectKey: string;
  projectName: string;
  issuePriority: string;
  issueCreatedAt: string;
  issueUpdatedAt: string;
  issueExpectedTimeSeconds: number;
  issueActualTimeSpentSeconds: number;
  issueRemainingEstimateSeconds: number;
  developerId: string | null;
  matchedDeveloperName: string;
  createdAt: string;
};

export type WorklogAuditDailyCell = {
  date: string;
  activity: "SUSPICIOUS" | "NO_COMMENT" | "LLM_ERROR" | "VALID" | "NONE";
};

export type WorklogAuditDailySummary = {
  authorAccountId: string;
  projectKey: string | null;
  dayCount: number;
  startDate: string | null;
  endDate: string | null;
  cells: WorklogAuditDailyCell[];
};

export type MissingLogNotification = {
  id: string;
  runId: string;
  projectKey: string;
  runDate: string;
  developerId: string | null;
  jiraAccountId: string;
  userName: string;
  email: string;
  hasLogged: boolean;
  emailStatus: "NOT_REQUIRED" | "SENT" | "FAILED" | "SKIPPED";
  createdAt: string;
};

function mapReminderRow(row: RemindersApiRow): ReminderNotification {
  return {
    id: String(row.id),
    developerId: row.developerId == null ? null : String(row.developerId),
    jiraAccountId: row.jiraAccountId ?? "",
    userName: row.userName,
    email: row.email ?? "",
    projectName: row.projectName,
    runDate: row.runDate,
    emailSent: row.emailSent,
    createdAt: row.createdAt
  };
}

function mapWorklogRow(row: WorklogApiRow): WorklogNotification {
  return {
    id: String(row.id),
    auditDate: row.auditDate,
    worklogId: row.worklogId,
    issueKey: row.issueKey ?? "",
    summary: row.summary ?? "",
    description: row.description ?? "",
    authorName: row.authorName ?? "",
    authorAccountId: row.authorAccountId ?? "",
    commentText: row.commentText ?? "",
    started: row.started ?? "",
    timeSpentSeconds: row.timeSpentSeconds ?? 0,
    classification: row.classification,
    reason: row.reason ?? "",
    flags: row.flags ?? [],
    projectKey: row.projectKey ?? "",
    projectName: row.projectName ?? row.projectKey ?? "",
    issuePriority: row.issuePriority ?? "",
    issueCreatedAt: row.issueCreatedAt ?? "",
    issueUpdatedAt: row.issueUpdatedAt ?? "",
    issueExpectedTimeSeconds: row.issueExpectedTimeSeconds ?? 0,
    issueActualTimeSpentSeconds: row.issueActualTimeSpentSeconds ?? 0,
    issueRemainingEstimateSeconds: row.issueRemainingEstimateSeconds ?? 0,
    developerId: row.developerId != null ? String(row.developerId) : null,
    matchedDeveloperName: row.matchedDeveloperName ?? "",
    createdAt: row.createdAt
  };
}

function mapMissingLogRow(row: MissingLogApiRow): MissingLogNotification {
  return {
    id: String(row.id),
    runId: String(row.runId),
    projectKey: row.projectKey,
    runDate: row.runDate,
    developerId: row.developerId == null ? null : String(row.developerId),
    jiraAccountId: row.jiraAccountId ?? "",
    userName: row.userName,
    email: row.email ?? "",
    hasLogged: row.hasLogged,
    emailStatus: row.emailStatus,
    createdAt: row.createdAt
  };
}

export async function fetchReminderNotifications(
  page: number,
  pageSize: number,
  params?: { projectKey?: string; projectName?: string; runDate?: string; emailSent?: boolean }
): Promise<{
  rows: ReminderNotification[];
  total: number;
  summary: { sent: number; notSent: number };
}> {
  try {
    const projectKey = params?.projectKey ?? params?.projectName;
    const { data } = await apiClient.get<{
      rows: RemindersApiRow[];
      total: number;
      summary: { sent: number; notSent: number };
    }>("/notifications/reminders", {
      params: {
        page,
        pageSize,
        projectKey: projectKey || undefined,
        runDate: params?.runDate || undefined,
        emailSent: params?.emailSent === undefined ? undefined : String(params.emailSent)
      }
    });
    return {
      rows: data.rows.map(mapReminderRow),
      total: data.total,
      summary: data.summary ?? { sent: 0, notSent: 0 }
    };
  } catch (e) {
    throw new Error(axiosMessage(e));
  }
}

export async function fetchWorklogNotifications(
  page: number,
  pageSize: number,
  params?: {
    auditDate?: string;
    projectKey?: string;
    issueKey?: string;
    classification?: string;
    authorAccountId?: string;
    q?: string;
  }
): Promise<{ rows: WorklogNotification[]; total: number }> {
  try {
    const { data } = await apiClient.get<{ rows: WorklogApiRow[]; total: number }>("/notifications/worklogs", {
      params: {
        page,
        pageSize,
        auditDate: params?.auditDate || undefined,
        projectKey: params?.projectKey || undefined,
        issueKey: params?.issueKey || undefined,
        classification: params?.classification || undefined,
        authorAccountId: params?.authorAccountId || undefined,
        q: params?.q || undefined
      }
    });
    return { rows: data.rows.map(mapWorklogRow), total: data.total };
  } catch (e) {
    throw new Error(axiosMessage(e));
  }
}

export async function fetchWorklogAuditDetail(id: string): Promise<WorklogNotification> {
  try {
    const { data } = await apiClient.get<WorklogApiRow>("/notifications/worklogs/detail", {
      params: { id }
    });
    return mapWorklogRow(data);
  } catch (e) {
    throw new Error(axiosMessage(e));
  }
}

export async function fetchWorklogAuditDailySummary(params: {
  authorAccountId: string;
  projectKey?: string;
  days?: number;
}): Promise<WorklogAuditDailySummary> {
  try {
    const { data } = await apiClient.get<WorklogAuditDailySummary>("/notifications/worklogs/daily-summary", {
      params: {
        authorAccountId: params.authorAccountId,
        projectKey: params.projectKey?.trim() || undefined,
        days: params.days ?? 30
      }
    });
    return data;
  } catch (e) {
    throw new Error(axiosMessage(e));
  }
}

export type MissingLogActivityCell = {
  date: string;
  hasLogged: boolean;
  reminderEmailStatus: "NOT_REQUIRED" | "SENT" | "FAILED";
  hasRecord: boolean;
  activity: "LOGGED" | "REMINDER_NO_LOG" | "MISSING" | "NO_DATA";
};

export type MissingLogActivityResponse = {
  developerId: number;
  projectKey: string;
  userName: string;
  email: string;
  dayCount: number;
  startDate: string | null;
  endDate: string | null;
  cells: MissingLogActivityCell[];
};

export async function fetchDeveloperMissingActivity(params: {
  developerId: string;
  projectKey: string;
  days?: number;
}): Promise<MissingLogActivityResponse> {
  try {
    const { data } = await apiClient.get<MissingLogActivityResponse>("/notifications/missing-logs/activity", {
      params: {
        developerId: params.developerId,
        projectKey: params.projectKey,
        days: params.days ?? 30
      }
    });
    return data;
  } catch (e) {
    throw new Error(axiosMessage(e));
  }
}

export async function fetchMissingLogNotifications(
  page: number,
  pageSize: number,
  params?: {
    projectKey?: string;
    fromDate?: string;
    toDate?: string;
    search?: string;
  }
): Promise<{
  rows: MissingLogNotification[];
  total: number;
  filters: { projectKeys: string[] };
}> {
  try {
    const { data } = await apiClient.get<{
      rows: MissingLogApiRow[];
      total: number;
      filters: { projectKeys: string[] };
    }>("/notifications/missing-logs", {
      params: {
        page,
        pageSize,
        projectKey: params?.projectKey || undefined,
        fromDate: params?.fromDate || undefined,
        toDate: params?.toDate || undefined,
        search: params?.search || undefined
      }
    });
    return { rows: data.rows.map(mapMissingLogRow), total: data.total, filters: data.filters };
  } catch (e) {
    throw new Error(axiosMessage(e));
  }
}
