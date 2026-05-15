export type Classification = "ON_TIME" | "LATE_GENUINE" | "SUSPICIOUS" | "MISSING_LOG";

export interface Project {
  id: string;
  name: string;
  jiraKey: string;
  managerName: string;
  startedDate: string | null;
  description: string | null;
  activeEngineerCount: number;
  lastSyncedAt?: string | null;
  /** Jira site URL (no trailing slash). */
  jiraUrl?: string | null;
  jiraEmail?: string | null;
  /** True when an API token is stored (token is never returned from API). */
  jiraCredentialsSet?: boolean;
}

export interface Engineer {
  id: string;
  name: string;
  employeeId: string | null;
  email: string;
  jiraAccountId: string | null;
  /** Display name from project row (for forms / legacy). */
  projectName: string;
  /** Jira / DB project key from `projects.project_key`. */
  projectKey: string;
  /** Project manager from `projects.manager_name`. */
  projectManager: string | null;
  /** Membership-level manager on `developers.manager_name` (optional). */
  managerName: string | null;
  status: "ACTIVE" | "INACTIVE";
  /** App account role from `users.role`. */
  role: "admin" | "developer";
  /** When false, missing-log reminder emails are not sent for this developer. */
  sendEmailReminders: boolean;
}

/** Directory row: same shape as Engineer (kept for gradual rename in UI copy). */
export type Developer = Engineer;

export interface SuspiciousLog {
  id: string;
  engineerName: string;
  issueKey: string;
  task: string;
  loggedHours: number;
  expectedHours: number;
  classification: Classification;
  confidence: number;
  reason: string;
}

export interface EmailNotification {
  id: string;
  engineerEmail: string;
  status: "SENT" | "FAILED" | "PENDING";
  retryAttempts: number;
  timestamp: string;
}

export interface DashboardStats {
  totalProjects: number;
  totalManagers: number;
  totalEngineers: number;
  engineersLoggedToday: number;
  missingLogsCount: number;
  suspiciousLogsCount: number;
  lateButGenuineCount: number;
  onTimeCompletion: number;
  avgProductivity: number;
}
