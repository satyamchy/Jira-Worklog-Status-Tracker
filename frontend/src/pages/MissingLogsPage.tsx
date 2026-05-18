import { useMemo, useState } from "react";
import { Badge } from "../components/Badge";
import { Table } from "../components/Table";
import { UserMissingActivityModal } from "../components/UserMissingActivityModal";
import { useAsync } from "../hooks/useAsync";
import { fetchMissingLogNotifications, type MissingLogNotification } from "../api/notificationsApi";
import { fetchProjectsList } from "../api/projectsEngineersApi";


function emailStatusTone(status: "NOT_REQUIRED" | "SENT" | "FAILED" | "SKIPPED"): "gray" | "green" | "red" {
  if (status === "SENT") return "green";
  if (status === "FAILED") return "red";
  return "gray"; // NOT_REQUIRED + SKIPPED
}
export function MissingLogsPage() {
  const [projectKey, setProjectKey] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const pageSize = 20;

  const [activityRow, setActivityRow] = useState<MissingLogNotification | null>(null);

  const { data: projectsData } = useAsync(() => fetchProjectsList(), []);

  const query = useMemo(
    () => ({
      projectKey: projectKey.trim().toUpperCase() || undefined,
      fromDate: fromDate || undefined,
      toDate: toDate || undefined,
      search: search.trim() || undefined
    }),
    [projectKey, fromDate, toDate, search]
  );

  const { data, loading, error } = useAsync(
    () => fetchMissingLogNotifications(page, pageSize, query),
    [page, query]
  );

  const rows = data?.rows ?? [];
  const total = data?.total ?? 0;
  const maxPage = Math.max(1, Math.ceil(total / pageSize));

  const openActivity = (row: MissingLogNotification) => {
    if (!row.developerId) {
      window.alert("This row has no developer id, so activity cannot be loaded.");
      return;
    }
    setActivityRow(row);
  };

  return (
    <div className="space-y-4">
      <h2 className="text-xl font-semibold text-slate-800">Missing Logs</h2>
      <p className="text-sm text-slate-600">
        Review days without worklogs. Click a row to open a 30-day activity calendar for that person and project.
      </p>

      <div className="surface-panel flex flex-col gap-3 p-4 md:flex-row md:flex-wrap md:items-end">
        <label className="flex min-w-[200px] flex-1 flex-col gap-1 text-sm text-slate-600">
          Project
          <select
            className="rounded-lg border border-slate-200 px-3 py-2 text-slate-900 shadow-sm outline-none focus:border-indigo-400 focus:ring-1 focus:ring-indigo-400"
            value={projectKey}
            onChange={(e) => {
              setProjectKey(e.target.value);
              setPage(1);
            }}
          >
            <option value="">All projects</option>
            {(projectsData ?? []).map((p) => (
              <option key={p.id} value={p.jiraKey}>
                {p.jiraKey} — {p.name}
              </option>
            ))}
          </select>
        </label>
        <label className="flex min-w-[180px] flex-col gap-1 text-sm text-slate-600">
          From date
          <input
            className="rounded-lg border border-slate-200 px-3 py-2 text-slate-900 shadow-sm outline-none focus:border-indigo-400 focus:ring-1 focus:ring-indigo-400"
            type="date"
            value={fromDate}
            onChange={(e) => {
              setFromDate(e.target.value);
              setPage(1);
            }}
          />
        </label>
        <label className="flex min-w-[180px] flex-col gap-1 text-sm text-slate-600">
          To date
          <input
            className="rounded-lg border border-slate-200 px-3 py-2 text-slate-900 shadow-sm outline-none focus:border-indigo-400 focus:ring-1 focus:ring-indigo-400"
            type="date"
            value={toDate}
            onChange={(e) => {
              setToDate(e.target.value);
              setPage(1);
            }}
          />
        </label>
        <label className="flex min-w-[220px] flex-[2] flex-col gap-1 text-sm text-slate-600">
          Search
          <input
            className="rounded-lg border border-slate-200 px-3 py-2 text-slate-900 shadow-sm outline-none focus:border-indigo-400 focus:ring-1 focus:ring-indigo-400"
            type="search"
            placeholder="Name or email…"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
          />
        </label>
      </div>

      {loading && <p className="text-sm text-slate-500">Loading…</p>}
      {error && <p className="text-sm text-red-600">{error}</p>}

      {!loading && (
        <Table headers={["Name", "Email", "Project", "Log Date", "Has Logged", "Email Status"]}>
          {rows.map((row) => (
            <tr
              key={row.id}
              className="cursor-pointer border-t border-slate-100 transition hover:bg-indigo-50/50"
              onClick={() => openActivity(row)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  openActivity(row);
                }
              }}
              tabIndex={0}
              role="button"
              aria-label={`Open activity for ${row.userName}`}
            >
              <td className="px-4 py-3 font-medium text-slate-800">{row.userName}</td>
              <td className="px-4 py-3 text-slate-700">{row.email || "—"}</td>
              <td className="px-4 py-3 text-slate-700">
                <span className="rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">{row.projectKey}</span>
              </td>
              <td className="px-4 py-3 text-slate-700">{row.runDate}</td>
              <td className="px-4 py-3">
                <Badge label={row.hasLogged ? "YES" : "NO"} tone={row.hasLogged ? "green" : "red"} />
              </td>
              <td className="px-4 py-3">
                <Badge label={row.emailStatus} tone={emailStatusTone(row.emailStatus)} />
              </td>
            </tr>
          ))}
        </Table>
      )}

      <div className="flex items-center justify-end gap-3">
        <button type="button" className="btn-secondary" disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>
          Prev
        </button>
        <span className="text-sm text-slate-600">
          Page {page} of {maxPage} ({total} total)
        </span>
        <button type="button" className="btn-secondary" disabled={page >= maxPage} onClick={() => setPage((p) => p + 1)}>
          Next
        </button>
      </div>

      <UserMissingActivityModal
        open={activityRow != null}
        onClose={() => setActivityRow(null)}
        developerId={activityRow?.developerId ?? null}
        projectKey={activityRow?.projectKey ?? ""}
        userName={activityRow?.userName ?? ""}
        email={activityRow?.email ?? ""}
      />
    </div>
  );
}
