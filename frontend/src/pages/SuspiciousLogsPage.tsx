import clsx from "clsx";
import { useMemo, useState } from "react";
import { Badge } from "../components/Badge";
import { Table } from "../components/Table";
import { WorklogAuditDetailModal } from "../components/WorklogAuditDetailModal";
import { useAsync } from "../hooks/useAsync";
import { fetchWorklogNotifications, type WorklogNotification } from "../api/notificationsApi";
import { fetchProjectsList } from "../api/projectsEngineersApi";
import { formatIsoDateTime, formatSecondsAsHhMm } from "../utils/formatDuration";

const CLASS_FILTERS = [
  { id: "", label: "All" },
  { id: "SUSPICIOUS", label: "Suspicious" },
  { id: "NO_COMMENT", label: "No comment" },
  { id: "VALID", label: "Valid" },
  { id: "LLM_ERROR", label: "LLM error" }
] as const;

function classificationTone(c: string): "green" | "yellow" | "red" | "gray" {
  if (c === "VALID") return "green";
  if (c === "SUSPICIOUS") return "red";
  if (c === "NO_COMMENT") return "yellow";
  return "gray";
}

function classificationLabel(c: string): string {
  if (c === "VALID") return "Valid";
  if (c === "SUSPICIOUS") return "Suspicious";
  if (c === "NO_COMMENT") return "No / poor comment";
  if (c === "LLM_ERROR") return "LLM error";
  return c || "Unknown";
}

export function SuspiciousLogsPage() {
  const [page, setPage] = useState(1);
  const pageSize = 20;
  const [projectKey, setProjectKey] = useState("");
  const [auditDate, setAuditDate] = useState("");
  const [issueKey, setIssueKey] = useState("");
  const [search, setSearch] = useState("");
  const [classFilter, setClassFilter] = useState<string>("");
  const [selected, setSelected] = useState<WorklogNotification | null>(null);

  const { data: projectsData } = useAsync(() => fetchProjectsList(), []);

  const query = useMemo(
    () => ({
      projectKey: projectKey.trim().toUpperCase() || undefined,
      auditDate: auditDate || undefined,
      issueKey: issueKey.trim() || undefined,
      q: search.trim() || undefined,
      classification: classFilter.trim() || undefined
    }),
    [projectKey, auditDate, issueKey, search, classFilter]
  );

  const { data, loading, error } = useAsync(() => fetchWorklogNotifications(page, pageSize, query), [page, query]);

  const logs = data?.rows ?? [];
  const total = data?.total ?? 0;
  const maxPage = Math.max(1, Math.ceil(total / pageSize));

  const selectProject = (key: string) => {
    setProjectKey(key);
    setPage(1);
  };

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-xl font-semibold text-slate-900">Suspicious logs</h2>
        <p className="mt-1 text-sm text-slate-600">
          Pick a project and audit date, then filter by classification. Audit dates follow when the worklog was logged in
          Jira (started / updated), not when sync ran.
        </p>
      </div>

      <div className="surface-panel p-4">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div className="min-w-0 flex-1 space-y-3 lg:max-w-[50%]">
            <div className="space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Project</p>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => selectProject("")}
                  className={clsx(
                    "rounded-full border px-3 py-1.5 text-xs font-semibold transition sm:text-sm",
                    projectKey === ""
                      ? "border-indigo-600 bg-indigo-600 text-white shadow-sm"
                      : "border-indigo-200/80 bg-white text-indigo-900 hover:bg-indigo-50"
                  )}
                >
                  All projects
                </button>
                {(projectsData ?? []).map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => selectProject(p.jiraKey)}
                    className={clsx(
                      "rounded-full border px-3 py-1.5 text-xs font-semibold transition sm:text-sm",
                      projectKey === p.jiraKey
                        ? "border-indigo-600 bg-indigo-600 text-white shadow-sm"
                        : "border-indigo-200/80 bg-white text-indigo-900 hover:bg-indigo-50"
                    )}
                    title={p.jiraKey}
                  >
                    {p.name}
                  </button>
                ))}
              </div>
            </div>

            <label className="flex max-w-xs flex-col gap-1 text-xs font-semibold uppercase tracking-wide text-slate-500">
              Audit date
              <input
                type="date"
                className="rounded-lg border border-indigo-100 bg-white px-3 py-2 text-sm font-normal normal-case tracking-normal text-slate-900 shadow-sm outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-200"
                value={auditDate}
                onChange={(e) => {
                  setAuditDate(e.target.value);
                  setPage(1);
                }}
              />
            </label>
          </div>

          <div className="flex min-w-0 flex-1 flex-col gap-2 lg:max-w-[50%] lg:items-end">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 lg:text-right">Classification</p>
            <div className="flex flex-wrap justify-start gap-1.5 lg:justify-end">
              {CLASS_FILTERS.map((f) => (
                <button
                  key={f.id || "all"}
                  type="button"
                  onClick={() => {
                    setClassFilter(f.id);
                    setPage(1);
                  }}
                  className={clsx(
                    "shrink-0 rounded-full border px-3 py-1.5 text-xs font-semibold transition sm:text-sm",
                    classFilter === f.id
                      ? "border-indigo-600 bg-indigo-600 text-white shadow-sm"
                      : "border-indigo-200/80 bg-white text-indigo-900 hover:bg-indigo-50"
                  )}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="mt-4 flex flex-col gap-3 border-t border-indigo-100/80 pt-3 sm:flex-row sm:flex-wrap sm:items-end">
          <label className="flex min-w-[140px] flex-col gap-1 text-xs font-medium text-slate-600 sm:max-w-[180px]">
            Issue key
            <input
              className="rounded-lg border border-indigo-100 bg-white px-3 py-2 text-sm shadow-sm outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-200"
              placeholder="SHFLR-1"
              value={issueKey}
              onChange={(e) => {
                setIssueKey(e.target.value);
                setPage(1);
              }}
            />
          </label>
          <label className="flex min-w-[200px] flex-[2] flex-col gap-1 text-xs font-medium text-slate-600">
            Search
            <input
              type="search"
              className="rounded-lg border border-indigo-100 bg-white px-3 py-2 text-sm shadow-sm outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-200"
              placeholder="Engineer, roster name, issue…"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
            />
          </label>
          {(projectKey || auditDate || issueKey || search || classFilter) && (
            <button
              type="button"
              className="btn-secondary text-xs sm:mb-0.5"
              onClick={() => {
                setProjectKey("");
                setAuditDate("");
                setIssueKey("");
                setSearch("");
                setClassFilter("");
                setPage(1);
              }}
            >
              Reset
            </button>
          )}
        </div>
      </div>

      {loading && <p className="text-sm text-slate-500">Loading…</p>}
      {error && <p className="text-sm text-red-600">{error}</p>}

      {!loading && (
        <Table
          headers={[
            //"Project",
            "Roster developer",
           // "Jira author",
            "Issue key",
            "Summary",
            //"Audit date",
            "Worklog date",
            "Time",
            "Class",
            "Flags",
            "Reason"
          ]}
        >
          {logs.map((log) => (
            <tr
              key={log.id}
              className="cursor-pointer border-t border-slate-100 transition hover:bg-indigo-50/60"
              onClick={() => setSelected(log)}
              tabIndex={0}
              role="button"
            >
              {/* <td className="px-4 py-3">
                <div className="text-sm font-medium text-slate-900">{log.projectName || log.projectKey || "—"}</div>
                {log.projectKey ? (
                  <div className="mt-0.5 font-mono text-[10px] text-slate-500">{log.projectKey}</div>
                ) : null}
              </td> */}
              <td className="px-4 py-3 text-sm font-medium text-slate-900">
                {log.matchedDeveloperName?.trim() || "—"}
              </td>
              {/* <td className="px-4 py-3 text-sm text-slate-700">
                {log.authorName || "—"}
                {log.authorAccountId ? (
                  <div className="mt-0.5 font-mono text-[10px] text-slate-500">{log.authorAccountId}</div>
                ) : null}
              </td> */}
              <td className="px-4 py-3 font-mono text-xs">{log.issueKey || "—"}</td>
              <td className="max-w-[12rem] truncate px-4 py-3 text-sm" title={log.summary}>
                {log.summary || "—"}
              </td>
              {/* <td className="whitespace-nowrap px-4 py-3 text-xs">{log.auditDate || "—"}</td> */}
              <td className="whitespace-nowrap px-4 py-3 text-xs">{formatIsoDateTime(log.started)}</td>
              <td className="whitespace-nowrap px-4 py-3 text-sm">{formatSecondsAsHhMm(log.timeSpentSeconds)}</td>
              <td className="px-4 py-3">
                <Badge label={classificationLabel(log.classification)} tone={classificationTone(log.classification)} />
              </td>
              <td className="max-w-[8rem] px-4 py-3 text-xs">{log.flags.length ? log.flags.join(", ") : "—"}</td>
              <td className="max-w-xs px-4 py-3 text-xs">
                <span className="line-clamp-2" title={log.reason}>
                  {log.reason?.trim() || "—"}
                </span>
              </td>
            </tr>
          ))}
        </Table>
      )}

      <div className="flex flex-wrap items-center justify-end gap-3">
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

      <WorklogAuditDetailModal
        open={selected != null}
        onClose={() => setSelected(null)}
        auditId={selected?.id ?? null}
        authorAccountId={selected?.authorAccountId ?? ""}
        authorName={selected?.authorName ?? ""}
        projectKey={selected?.projectKey ?? ""}
      />
    </div>
  );
}
