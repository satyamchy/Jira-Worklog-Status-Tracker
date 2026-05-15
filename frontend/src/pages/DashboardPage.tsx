import { useCallback, useMemo, useState } from "react";
import { AlertTriangle, Briefcase, CalendarCheck, FolderKanban, UserCheck, Users } from "lucide-react";
import { LoadingSkeleton } from "../components/LoadingSkeleton";
import { StatCard } from "../components/StatCard";
import { PerformanceCharts } from "../charts/PerformanceCharts";
import { useAsync } from "../hooks/useAsync";
import { fetchDashboardMetrics } from "../api/dashboardApi";
import { fetchProjectsList } from "../api/projectsEngineersApi";

export function DashboardPage() {
  const [projectKey, setProjectKey] = useState("");

  const loadMetrics = useCallback(() => fetchDashboardMetrics(projectKey.trim() || undefined), [projectKey]);
  const { data: metrics, loading, error } = useAsync(loadMetrics, [projectKey]);

  const { data: projects } = useAsync(() => fetchProjectsList(), []);

  const charts = useMemo(() => {
    if (!metrics?.charts) {
      return {
        weeklyLoggedByDay: [],
        suspiciousVsGenuine: [],
        projectActiveDevelopers: [],
        logConsistencyByDay: []
      };
    }
    return metrics.charts;
  }, [metrics]);

  const filterLabel = projectKey.trim() ? `Showing data for ${projectKey.trim().toUpperCase()} only.` : "Aggregated across every project in the database.";

  if (loading && !metrics) {
    return <div className="grid grid-cols-1 gap-4 md:grid-cols-3">{Array.from({ length: 6 }).map((_, i) => <LoadingSkeleton key={i} />)}</div>;
  }

  if (error) {
    return <p className="text-sm text-red-600">{error}</p>;
  }

  if (!metrics) {
    return null;
  }

  return (
    <div className="space-y-6">
      <div className="surface-panel flex flex-col gap-3 p-4 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        <div>
          <h2 className="text-xl font-semibold text-slate-900">Dashboard</h2>
          <p className="mt-0.5 text-sm text-slate-600">Live counts from projects, developers, and today&apos;s batch log status.</p>
          <p className="mt-1 text-xs text-indigo-700/90">{filterLabel}</p>
        </div>
        <label className="flex min-w-[200px] max-w-xs flex-col gap-1 text-xs font-medium text-slate-600 sm:min-w-[220px]">
          Scope metrics by project
          <select
            className="rounded-lg border border-indigo-200/80 bg-white px-3 py-2 text-sm text-slate-900 shadow-sm outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-200"
            value={projectKey}
            onChange={(e) => setProjectKey(e.target.value)}
          >
            <option value="">All projects</option>
            {(projects ?? []).map((p) => (
              <option key={p.id} value={p.jiraKey}>
                {p.jiraKey}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3 xl:grid-cols-6">
        <StatCard
          title="Total projects"
          value={metrics.totalProjects}
          hint="Rows in the projects table."
          icon={FolderKanban}
        />
        <StatCard
          title="Total managers"
          value={metrics.totalManagers}
          hint="Distinct non-empty manager names on projects."
          icon={Briefcase}
        />
        <StatCard
          title="Total developers"
          value={metrics.totalDevelopers}
          hint="Developer memberships (all statuses)."
          icon={Users}
        />
        <StatCard
          title="Active developers"
          value={metrics.activeDevelopers}
          hint="Active app user or legacy ACTIVE without inactive flag."
          icon={UserCheck}
        />
        <StatCard
          title="Logged today"
          value={metrics.developersLoggedToday}
          hint="Unique developers with has_logged for today’s batch run."
          icon={CalendarCheck}
        />
        <StatCard
          title="Missing logs (today)"
          value={metrics.missingLogUsers}
          hint="Active roster still without a log for today."
          icon={AlertTriangle}
        />
      </div>

      {loading && metrics && (
        <p className="text-xs text-slate-500" aria-live="polite">
          Refreshing…
        </p>
      )}

      <section>
        <h3 className="mb-2 text-sm font-semibold text-slate-800">Trends & distribution</h3>
        <p className="mb-3 text-xs text-slate-600">
          Charts use the same filters as above. Line = daily worklogs logged; pie = audit classifications; bars = active headcount by project; area = share of roster that logged each day.
        </p>
        <PerformanceCharts charts={charts} />
      </section>
    </div>
  );
}
