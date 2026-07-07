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
  parentIssueId: string | null;
  parentIssueKey: string | null;
  parentSummary: string | null;
  ticketUrl: string | null;
  authorName: string | null;
  authorAccountId: string | null;
  commentText: string | null;
  started: string | null;
  timeSpentSeconds: number | null;
  classification: string;
  reason: string | null;
  flags: string[] | null;
  llmQualityScore: number | null;
  llmConfidence: number | null;
  llmAlignment: string | null;
  llmSignals: string[] | null;
  llmModel: string | null;
  llmReviewHash: string | null;
  llmReviewedAt: string | null;
  projectKey: string | null;
  projectName: string | null;
  issuePriority: string | null;
  issueCreatedAt: string | null;
  issueUpdatedAt: string | null;
  issueExpectedTimeSeconds: number | null;
  issueActualTimeSpentSeconds: number | null;
  issueRemainingEstimateSeconds: number | null;
  issueOriginalEstimateSeconds: number | null;
  issueHasOriginalEstimate: boolean | null;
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
  issueId: string;
  issueKey: string;
  summary: string;
  description: string;
  parentIssueId: string | null;
  parentIssueKey: string | null;
  parentSummary: string;
  ticketUrl: string;
  authorName: string;
  authorAccountId: string;
  commentText: string;
  started: string;
  timeSpentSeconds: number;
  classification: string;
  reason: string;
  flags: string[];
  llmQualityScore: number | null;
  llmConfidence: number | null;
  llmAlignment: string | null;
  llmSignals: string[];
  llmModel: string | null;
  llmReviewHash: string | null;
  llmReviewedAt: string | null;
  projectKey: string;
  projectName: string;
  issuePriority: string;
  issueCreatedAt: string;
  issueUpdatedAt: string;
  issueExpectedTimeSeconds: number;
  issueActualTimeSpentSeconds: number;
  issueRemainingEstimateSeconds: number;
  issueOriginalEstimateSeconds: number;
  issueHasOriginalEstimate: boolean;
  developerId: string | null;
  matchedDeveloperName: string;
  createdAt: string;
};

export type WorklogTicketDetail = {
  issueId: string;
  issueKey: string;
  summary: string;
  description: string;
  priority: string;
  createdAt: string;
  updatedAt: string;
  expectedTimeSeconds: number;
  actualTimeSpentSeconds: number;
  remainingEstimateSeconds: number;
  originalEstimateSeconds?: number;
  hasOriginalEstimate?: boolean;
  parentIssueId: string | null;
  parentIssueKey: string | null;
  parentSummary: string;
  ticketUrl: string;
  status?: string | null;
  assigneeName?: string | null;
  assigneeAccountId?: string | null;
  reporterName?: string | null;
  reporterAccountId?: string | null;
};

export type WorklogTicketWorklog = {
  worklogId: string;
  authorName: string;
  authorAccountId: string;
  started: string;
  updatedAt: string;
  timeSpentSeconds: number;
  commentText: string;
};

export type WorklogTicketComment = {
  id: string;
  authorName: string;
  authorAccountId: string;
  body: string;
  created: string | null;
  updated: string | null;
};

export type WorklogAuditDetailResponse = {
  audit: WorklogNotification;
  ticket: WorklogTicketDetail;
  worklogs: WorklogTicketWorklog[];
  comments: WorklogTicketComment[];
  localRelatedAudits: WorklogNotification[];
  warnings: string[];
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

export type DeveloperActivityCell = {
  date: string;
  hasRecord: boolean;
  hasLogged: boolean;
  reminderEmailStatus: "NOT_REQUIRED" | "SENT" | "FAILED" | "SKIPPED";
  totalWorklogs: number;
  totalTimeSpentSeconds: number;
  overallStatus: "VALID" | "SUSPICIOUS" | "NO_COMMENT" | "NO_LOG" | string;
  worstClassification: "SUSPICIOUS" | "NO_COMMENT" | "LLM_ERROR" | "VALID" | "NONE" | string;
  validCount: number;
  suspiciousCount: number;
  noCommentCount: number;
  llmErrorCount: number;
  withEstimateWorklogs: number;
  missingEstimateWorklogs: number;
  estimateCoveragePercent: number;
  worklogs: DeveloperActivityWorklog[];
  activity: "LOGGED" | "SUSPICIOUS" | "NO_COMMENT" | "LLM_ERROR" | "REMINDER_NO_LOG" | "MISSING" | "NO_DATA" | string;
};

export type DeveloperActivityWorklog = {
  id: number;
  worklogId: string;
  issueKey: string;
  summary: string;
  started: string;
  timeSpentSeconds: number;
  classification: string;
  reason: string;
  flags: string[];
  llmQualityScore?: number | null;
  llmConfidence?: number | null;
  llmAlignment?: string | null;
  llmSignals?: string[];
  llmModel?: string | null;
  llmReviewedAt?: string | null;
  commentText: string;
  hasOriginalEstimate: boolean;
  originalEstimateSeconds: number;
};

export type DeveloperActivitySummary = {
  loggedDays: number;
  missingDays: number;
  reminderDays: number;
  totalWorklogs: number;
  totalTimeSpentSeconds: number;
  validCount: number;
  suspiciousCount: number;
  noCommentCount: number;
  llmErrorCount: number;
  withEstimateWorklogs: number;
  missingEstimateWorklogs: number;
  estimateCoveragePercent: number;
  adherenceScore: number;
};

export type DeveloperActivityDelta = {
  adherenceScore: number;
  loggedDays: number;
  missingDays: number;
  reminderDays: number;
  totalWorklogs: number;
  totalTimeSpentSeconds: number;
  validCount: number;
  suspiciousCount: number;
  noCommentCount: number;
  missingEstimateWorklogs: number;
  estimateCoveragePercent: number;
};

export type DeveloperActivityTrend = "IMPROVING" | "DECLINING" | "STABLE";

export type DeveloperActivityComparisonRange = {
  startDate: string;
  endDate: string;
};

export type DeveloperActivityResponse = {
  developerId: string;
  projectKey: string;
  projectName: string;
  userName: string;
  email: string;
  jiraAccountId: string;
  dayCount: number;
  startDate: string | null;
  endDate: string | null;
  summary: DeveloperActivitySummary;
  adherenceScore: number;
  comparisonSummary: DeveloperActivitySummary | null;
  comparisonAdherenceScore: number | null;
  comparisonRange: DeveloperActivityComparisonRange | null;
  delta: DeveloperActivityDelta | null;
  trend: DeveloperActivityTrend;
  reviewSignals: string[];
  cells: DeveloperActivityCell[];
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
    issueId: row.issueId ?? "",
    issueKey: row.issueKey ?? "",
    summary: row.summary ?? "",
    description: row.description ?? "",
    parentIssueId: row.parentIssueId ?? null,
    parentIssueKey: row.parentIssueKey ?? null,
    parentSummary: row.parentSummary ?? "",
    ticketUrl: row.ticketUrl ?? "",
    authorName: row.authorName ?? "",
    authorAccountId: row.authorAccountId ?? "",
    commentText: row.commentText ?? "",
    started: row.started ?? "",
    timeSpentSeconds: row.timeSpentSeconds ?? 0,
    classification: row.classification,
    reason: row.reason ?? "",
    flags: row.flags ?? [],
    llmQualityScore: row.llmQualityScore ?? null,
    llmConfidence: row.llmConfidence ?? null,
    llmAlignment: row.llmAlignment ?? null,
    llmSignals: row.llmSignals ?? [],
    llmModel: row.llmModel ?? null,
    llmReviewHash: row.llmReviewHash ?? null,
    llmReviewedAt: row.llmReviewedAt ?? null,
    projectKey: row.projectKey ?? "",
    projectName: row.projectName ?? row.projectKey ?? "",
    issuePriority: row.issuePriority ?? "",
    issueCreatedAt: row.issueCreatedAt ?? "",
    issueUpdatedAt: row.issueUpdatedAt ?? "",
    issueExpectedTimeSeconds: row.issueExpectedTimeSeconds ?? 0,
    issueActualTimeSpentSeconds: row.issueActualTimeSpentSeconds ?? 0,
    issueRemainingEstimateSeconds: row.issueRemainingEstimateSeconds ?? 0,
    issueOriginalEstimateSeconds: row.issueOriginalEstimateSeconds ?? row.issueExpectedTimeSeconds ?? 0,
    issueHasOriginalEstimate: Boolean(row.issueHasOriginalEstimate ?? Number(row.issueExpectedTimeSeconds ?? 0) > 0),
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

function mapTicketDetail(ticket: WorklogAuditDetailResponse["ticket"]): WorklogTicketDetail {
  return {
    issueId: ticket.issueId ?? "",
    issueKey: ticket.issueKey ?? "",
    summary: ticket.summary ?? "",
    description: ticket.description ?? "",
    priority: ticket.priority ?? "",
    createdAt: ticket.createdAt ?? "",
    updatedAt: ticket.updatedAt ?? "",
    expectedTimeSeconds: ticket.expectedTimeSeconds ?? 0,
    actualTimeSpentSeconds: ticket.actualTimeSpentSeconds ?? 0,
    remainingEstimateSeconds: ticket.remainingEstimateSeconds ?? 0,
    originalEstimateSeconds: ticket.originalEstimateSeconds ?? ticket.expectedTimeSeconds ?? 0,
    hasOriginalEstimate: Boolean(ticket.hasOriginalEstimate ?? Number(ticket.expectedTimeSeconds ?? 0) > 0),
    parentIssueId: ticket.parentIssueId ?? null,
    parentIssueKey: ticket.parentIssueKey ?? null,
    parentSummary: ticket.parentSummary ?? "",
    ticketUrl: ticket.ticketUrl ?? "",
    status: ticket.status ?? null,
    assigneeName: ticket.assigneeName ?? null,
    assigneeAccountId: ticket.assigneeAccountId ?? null,
    reporterName: ticket.reporterName ?? null,
    reporterAccountId: ticket.reporterAccountId ?? null
  };
}

export async function fetchWorklogAuditDetail(id: string): Promise<WorklogAuditDetailResponse> {
  try {
    const { data } = await apiClient.get<{
      audit: WorklogApiRow;
      ticket: WorklogTicketDetail;
      worklogs: WorklogTicketWorklog[];
      comments: WorklogTicketComment[];
      localRelatedAudits: WorklogApiRow[];
      warnings: string[];
    }>("/notifications/worklogs/detail", {
      params: { id }
    });
    return {
      audit: mapWorklogRow(data.audit),
      ticket: mapTicketDetail(data.ticket),
      worklogs: data.worklogs ?? [],
      comments: data.comments ?? [],
      localRelatedAudits: (data.localRelatedAudits ?? []).map(mapWorklogRow),
      warnings: data.warnings ?? []
    };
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

export async function fetchDeveloperActivity(params: {
  developerId: string;
  projectKey: string;
  days?: number;
  fromDate?: string;
  toDate?: string;
  compare?: boolean;
}): Promise<DeveloperActivityResponse> {
  try {
    const { data } = await apiClient.get<DeveloperActivityResponse>("/notifications/developer-activity", {
      params: {
        developerId: params.developerId,
        projectKey: params.projectKey,
        days: params.days ?? 90,
        fromDate: params.fromDate || undefined,
        toDate: params.toDate || undefined,
        compare: params.compare === undefined ? undefined : String(params.compare)
      }
    });
    const fallbackSummary: DeveloperActivitySummary = {
      loggedDays: 0,
      missingDays: 0,
      reminderDays: 0,
      totalWorklogs: 0,
      totalTimeSpentSeconds: 0,
      validCount: 0,
      suspiciousCount: 0,
      noCommentCount: 0,
      llmErrorCount: 0,
      withEstimateWorklogs: 0,
      missingEstimateWorklogs: 0,
      estimateCoveragePercent: 0,
      adherenceScore: 0
    };
    const summary = data.summary ?? fallbackSummary;
    return {
      ...data,
      developerId: String(data.developerId),
      cells: (data.cells ?? []).map((cell) => ({
        ...cell,
        worklogs: (cell.worklogs ?? []).map((log) => ({
          ...log,
          flags: log.flags ?? [],
          llmSignals: log.llmSignals ?? []
        }))
      })),
      summary,
      adherenceScore: data.adherenceScore ?? summary.adherenceScore ?? 0,
      comparisonSummary: data.comparisonSummary ?? null,
      comparisonAdherenceScore: data.comparisonAdherenceScore ?? null,
      comparisonRange: data.comparisonRange ?? null,
      delta: data.delta ?? null,
      trend: data.trend ?? "STABLE",
      reviewSignals: data.reviewSignals ?? []
    };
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
