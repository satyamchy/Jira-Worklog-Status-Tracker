import { apiClient } from "../services/apiClient";
import type { Engineer, Project } from "../types/dashboard";

export type ApiProjectRow = {
  id: number;
  projectName: string;
  projectKey: string;
  managerName: string;
  startedDate: string | null;
  description: string | null;
  activeEngineerCount: number;
  lastSyncedAt?: string | null;
  jiraUrl?: string | null;
  jiraEmail?: string | null;
  jiraCredentialsSet?: boolean;
};

export type ApiEngineerRow = {
  id: number;
  name: string;
  email: string | null;
  appRole?: string;
  jiraAccountId: string | null;
  projectJiraKey: string | null;
  projectName: string;
  employeeId: string | null;
  managerName: string | null;
  projectManagerName?: string | null;
  status: string;
  sendEmailReminders?: boolean;
};

export type DeveloperPerformanceBracket = "TOP" | "ABOVE_AVERAGE" | "AVERAGE" | "BELOW_AVERAGE" | "BOTTOM" | "LIMITED";
export type DeveloperPerformanceCoverage = "NORMAL" | "LIMITED";

export type DeveloperPerformanceSummary = {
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
};

export type DeveloperPerformanceRow = {
  developerId: string;
  name: string;
  email: string;
  jiraAccountId: string;
  projectKey: string;
  projectName: string;
  adherenceScore: number;
  rank: number;
  percentile: number;
  bracket: DeveloperPerformanceBracket;
  summary: DeveloperPerformanceSummary;
};

export type DeveloperPerformanceResponse = {
  startDate: string;
  endDate: string;
  dayCount: number;
  cohortSize: number;
  coverage: DeveloperPerformanceCoverage;
  scoreBasis: "PROCESS_ADHERENCE";
  rows: DeveloperPerformanceRow[];
  topPerformers: DeveloperPerformanceRow[];
  averagePerformers: DeveloperPerformanceRow[];
  bottomPerformers: DeveloperPerformanceRow[];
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

export function mapApiProjectToProject(p: ApiProjectRow): Project {
  return {
    id: String(p.id),
    name: p.projectName,
    jiraKey: p.projectKey,
    managerName: p.managerName ?? "",
    startedDate: p.startedDate ?? null,
    description: p.description ?? null,
    activeEngineerCount: p.activeEngineerCount ?? 0,
    lastSyncedAt: p.lastSyncedAt ?? null,
    jiraUrl: p.jiraUrl ?? null,
    jiraEmail: p.jiraEmail ?? null,
    jiraCredentialsSet: p.jiraCredentialsSet ?? false
  };
}

export async function syncProject(projectKey: string): Promise<{ lastSuccessfulSyncAt: string; sinceIso: string | null }> {
  try {
    const { data } = await apiClient.post<{ lastSuccessfulSyncAt: string; sinceIso: string | null }>(
      "/runs/sync-project",
      { projectKey }
    );
    return data;
  } catch (e) {
    throw new Error(axiosMessage(e));
  }
}

export function mapApiEngineerToEngineer(e: ApiEngineerRow): Engineer {
  const status = e.status === "INACTIVE" ? "INACTIVE" : "ACTIVE";
  const roleRaw = (e.appRole ?? "developer").toLowerCase();
  const role: "admin" | "developer" = roleRaw === "admin" ? "admin" : "developer";
  return {
    id: String(e.id),
    name: e.name,
    employeeId: e.employeeId,
    email: e.email ?? "",
    jiraAccountId: e.jiraAccountId,
    projectKey: e.projectJiraKey ?? "",
    projectName: e.projectName ?? "",
    projectManager:
      e.projectManagerName != null && String(e.projectManagerName).trim() !== "" ? String(e.projectManagerName).trim() : null,
    managerName: e.managerName,
    status,
    role,
    sendEmailReminders: e.sendEmailReminders !== false
  };
}

export async function fetchProjectsList(): Promise<Project[]> {
  try {
    const { data } = await apiClient.get<{ projects: ApiProjectRow[] }>("/projects");
    return data.projects.map(mapApiProjectToProject);
  } catch (e) {
    throw new Error(axiosMessage(e));
  }
}

export async function createProjectApi(input: {
  projectName: string;
  projectKey: string;
  jiraUrl: string;
  jiraEmail: string;
  jiraApiToken: string;
  managerName?: string | null;
  startedDate?: string | null;
  description?: string | null;
}): Promise<Project> {
  try {
    const { data } = await apiClient.post<ApiProjectRow>("/projects", {
      projectName: input.projectName,
      projectKey: input.projectKey,
      jiraUrl: input.jiraUrl,
      jiraEmail: input.jiraEmail,
      jiraApiToken: input.jiraApiToken,
      managerName: input.managerName ?? "",
      startedDate: input.startedDate ?? null,
      description: input.description ?? null
    });
    return mapApiProjectToProject({ ...data, activeEngineerCount: data.activeEngineerCount ?? 0 });
  } catch (e) {
    throw new Error(axiosMessage(e));
  }
}

export async function validateProjectJiraApi(input: {
  projectKey: string;
  jiraUrl: string;
  jiraEmail: string;
  jiraApiToken: string;
}): Promise<{
  projectKey: string;
  existsInDb: boolean;
  existsInJira: boolean;
  jiraCheckSuccess: boolean;
  message?: string;
}> {
  try {
    const { data } = await apiClient.post<{
      projectKey: string;
      existsInDb: boolean;
      existsInJira: boolean;
      jiraCheckSuccess: boolean;
      message?: string;
    }>("/projects/validate-jira", input);
    return data;
  } catch (e) {
    throw new Error(axiosMessage(e));
  }
}

export async function checkJiraProjectExists(projectKey: string): Promise<{ exists: boolean; message?: string }> {
  try {
    const { data } = await apiClient.get<{ success: boolean; exists: boolean; message?: string }>("/jira/checkproject", {
      params: { projectKey }
    });
    return { exists: data.exists, message: data.message };
  } catch (e) {
    throw new Error(axiosMessage(e));
  }
}

export async function checkProjectKeyStatus(projectKey: string): Promise<{
  projectKey: string;
  existsInDb: boolean;
  existsInJira: boolean;
  jiraCheckSuccess: boolean;
  message?: string;
}> {
  try {
    const { data } = await apiClient.get<{
      projectKey: string;
      existsInDb: boolean;
      existsInJira: boolean;
      jiraCheckSuccess: boolean;
      message?: string;
    }>("/projects/checkkey", {
      params: { projectKey }
    });
    return data;
  } catch (e) {
    throw new Error(axiosMessage(e));
  }
}

export async function updateProjectApi(
  id: string,
  patch: Partial<{
    projectName: string;
    managerName: string | null;
    startedDate: string | null;
    description: string | null;
    jiraUrl: string;
    jiraEmail: string;
    jiraApiToken: string;
  }>
): Promise<Project> {
  try {
    const { data } = await apiClient.patch<ApiProjectRow>(`/projects/${id}`, patch);
    return mapApiProjectToProject(data);
  } catch (e) {
    throw new Error(axiosMessage(e));
  }
}

export async function deleteProjectApi(id: string): Promise<void> {
  try {
    await apiClient.delete(`/projects/${id}`);
  } catch (e) {
    throw new Error(axiosMessage(e));
  }
}

export async function fetchEngineersPage(
  page: number,
  pageSize: number,
  opts: {
    q?: string;
    projectKey?: string;
    status?: "all" | "active" | "inactive";
    role?: "all" | "admin" | "developer";
  } = {}
): Promise<{ rows: Engineer[]; total: number }> {
  try {
    const params: Record<string, string | number | undefined> = { page, pageSize };
    const q = opts.q?.trim();
    if (q) params.q = q;
    const pk = opts.projectKey?.trim();
    if (pk) params.projectKey = pk.toUpperCase();
    if (opts.status && opts.status !== "all") params.status = opts.status;
    if (opts.role && opts.role !== "all") params.role = opts.role;

    const { data } = await apiClient.get<{ rows: ApiEngineerRow[]; total: number }>("/engineers", { params });
    return {
      rows: data.rows.map(mapApiEngineerToEngineer),
      total: data.total
    };
  } catch (e) {
    throw new Error(axiosMessage(e));
  }
}

export async function fetchEngineerById(id: string): Promise<Engineer> {
  try {
    const { data } = await apiClient.get<ApiEngineerRow>(`/engineers/${encodeURIComponent(id)}`);
    return mapApiEngineerToEngineer(data);
  } catch (e) {
    throw new Error(axiosMessage(e));
  }
}

export async function fetchDeveloperPerformance(params: {
  projectKey?: string;
  days?: number;
  fromDate?: string;
  toDate?: string;
} = {}): Promise<DeveloperPerformanceResponse> {
  try {
    const { data } = await apiClient.get<DeveloperPerformanceResponse>("/engineers/performance", {
      params: {
        projectKey: params.projectKey?.trim() || undefined,
        days: params.days ?? 90,
        fromDate: params.fromDate || undefined,
        toDate: params.toDate || undefined
      }
    });
    return {
      ...data,
      rows: (data.rows ?? []).map((row) => ({ ...row, developerId: String(row.developerId) })),
      topPerformers: (data.topPerformers ?? []).map((row) => ({ ...row, developerId: String(row.developerId) })),
      averagePerformers: (data.averagePerformers ?? []).map((row) => ({ ...row, developerId: String(row.developerId) })),
      bottomPerformers: (data.bottomPerformers ?? []).map((row) => ({ ...row, developerId: String(row.developerId) }))
    };
  } catch (e) {
    throw new Error(axiosMessage(e));
  }
}

export async function createDeveloperForProjectApi(
  projectKey: string,
  input: {
    name: string;
    email: string;
    role: "admin" | "developer";
    status: "ACTIVE" | "INACTIVE";
    jiraAccountId?: string;
    managerName?: string;
    employeeId?: string;
    adminPassword?: string;
    sendEmailReminders?: boolean;
  }
): Promise<Engineer> {
  try {
    const key = encodeURIComponent(projectKey.trim());
    const { data } = await apiClient.post<ApiEngineerRow>(`/projects/${key}/engineers`, {
      name: input.name,
      email: input.email,
      role: input.role,
      status: input.status,
      jiraAccountId: input.jiraAccountId,
      managerName: input.managerName,
      employeeId: input.employeeId,
      adminPassword: input.adminPassword,
      sendEmailReminders: input.sendEmailReminders
    });
    return mapApiEngineerToEngineer(data);
  } catch (e) {
    throw new Error(axiosMessage(e));
  }
}

export async function updateEngineerApi(
  id: string,
  patch: Partial<{
    name: string;
    email: string;
    role: "admin" | "developer";
    adminPassword: string;
    status: "ACTIVE" | "INACTIVE";
    jiraAccountId: string | null;
    managerName: string | null;
    projectName: string | null;
    employeeId: string | null;
    sendEmailReminders: boolean;
  }>
): Promise<Engineer> {
  try {
    const { data } = await apiClient.patch<ApiEngineerRow>(`/engineers/${id}`, patch);
    return mapApiEngineerToEngineer(data);
  } catch (e) {
    throw new Error(axiosMessage(e));
  }
}

export async function deleteEngineerApi(id: string): Promise<void> {
  try {
    await apiClient.delete(`/engineers/${id}`);
  } catch (e) {
    throw new Error(axiosMessage(e));
  }
}
