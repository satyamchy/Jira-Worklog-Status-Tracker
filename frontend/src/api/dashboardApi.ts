import { apiClient } from "../services/apiClient";

export type DashboardChartsPayload = {
  weeklyLoggedByDay: { day: string; count: number }[];
  suspiciousVsGenuine: { name: string; value: number; fill: string }[];
  projectActiveDevelopers: { project: string; value: number }[];
  logConsistencyByDay: { day: string; score: number }[];
};

export type DashboardMetricsPayload = {
  projectKey: string | null;
  totalProjects: number;
  totalManagers: number;
  totalDevelopers: number;
  activeDevelopers: number;
  developersLoggedToday: number;
  missingLogUsers: number;
  charts: DashboardChartsPayload;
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

export async function fetchDashboardMetrics(projectKey?: string): Promise<DashboardMetricsPayload> {
  try {
    const { data } = await apiClient.get<DashboardMetricsPayload>("/dashboard/metrics", {
      params: projectKey?.trim() ? { projectKey: projectKey.trim().toUpperCase() } : undefined
    });
    return data;
  } catch (e) {
    throw new Error(axiosMessage(e));
  }
}
