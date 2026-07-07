import clsx from "clsx";
import { useCallback, useEffect, useId, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import type { Developer } from "../types/dashboard";
import { Table } from "../components/Table";
import { useAsync } from "../hooks/useAsync";
import {
  createDeveloperForProjectApi,
  deleteEngineerApi,
  fetchDeveloperPerformance,
  fetchEngineersPage,
  fetchProjectsList,
  updateEngineerApi,
  type DeveloperPerformanceRow
} from "../api/projectsEngineersApi";

type ModalMode = "add" | "edit";

function isValidEmail(v: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim());
}

function ToggleGroup<T extends string>({
  label,
  value,
  onChange,
  options
}: {
  label: string;
  value: T;
  onChange: (v: T) => void;
  options: { id: T; label: string }[];
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <span className="text-[11px] font-medium uppercase tracking-wide text-slate-500">{label}</span>
      <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50/80 p-0.5 shadow-inner">
        {options.map((o) => (
          <button
            key={o.id}
            type="button"
            onClick={() => onChange(o.id)}
            className={clsx(
              "rounded-md px-2.5 py-1.5 text-xs font-medium transition sm:px-3",
              value === o.id ? "bg-white text-slate-900 shadow-sm ring-1 ring-slate-200/80" : "text-slate-600 hover:text-slate-900"
            )}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

export function DevelopersPage() {
  const navigate = useNavigate();
  const projectHintListId = useId();
  const [page, setPage] = useState(1);
  const [filterProjectKey, setFilterProjectKey] = useState("");
  const [filterStatus, setFilterStatus] = useState<"all" | "active" | "inactive">("all");
  const [filterRole, setFilterRole] = useState<"all" | "admin" | "developer">("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);
  const pageSize = 20;

  const load = useCallback(
    () =>
      fetchEngineersPage(page, pageSize, {
        q: searchQuery.trim() || undefined,
        projectKey: filterProjectKey.trim() || undefined,
        status: filterStatus,
        role: filterRole
      }),
    [page, pageSize, searchQuery, filterProjectKey, filterStatus, filterRole, refreshKey]
  );
  const { data, loading, error } = useAsync(load, [page, searchQuery, filterProjectKey, filterStatus, filterRole, refreshKey]);
  const loadPerformance = useCallback(
    () =>
      fetchDeveloperPerformance({
        projectKey: filterProjectKey.trim() || undefined,
        days: 90
      }),
    [filterProjectKey, refreshKey]
  );
  const { data: performance, loading: performanceLoading, error: performanceError } = useAsync(loadPerformance, [filterProjectKey, refreshKey]);

  const total = data?.total ?? 0;
  const maxPage = Math.max(1, Math.ceil(total / pageSize));
  const performanceByDeveloperId = useMemo(() => {
    const map = new Map<string, DeveloperPerformanceRow>();
    for (const row of performance?.rows ?? []) {
      map.set(row.developerId, row);
    }
    return map;
  }, [performance?.rows]);

  const [modalMode, setModalMode] = useState<ModalMode | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [projectHints, setProjectHints] = useState<{ jiraKey: string; label: string }[]>([]);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [projectKeyForAdd, setProjectKeyForAdd] = useState("");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<"admin" | "developer">("developer");
  const [adminPassword, setAdminPassword] = useState("");
  const [jiraAccountId, setJiraAccountId] = useState("");
  const [employeeId, setEmployeeId] = useState("");
  const [managerName, setManagerName] = useState("");
  const [status, setStatus] = useState<"ACTIVE" | "INACTIVE">("ACTIVE");
  const [sendEmailReminders, setSendEmailReminders] = useState(true);
  const [projectName, setProjectName] = useState("");

  const bump = () => setRefreshKey((k) => k + 1);

  useEffect(() => {
    let cancelled = false;
    fetchProjectsList()
      .then((ps) => {
        if (!cancelled) setProjectHints(ps.map((p) => ({ jiraKey: p.jiraKey, label: `${p.name} (${p.jiraKey})` })));
      })
      .catch(() => {
        if (!cancelled) setProjectHints([]);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const loadProjectHints = async () => {
    try {
      const projects = await fetchProjectsList();
      setProjectHints(projects.map((p) => ({ jiraKey: p.jiraKey, label: `${p.name} (${p.jiraKey})` })));
    } catch {
      setProjectHints([]);
    }
  };

  const openAdd = async () => {
    setFormError(null);
    setModalMode("add");
    setEditingId(null);
    setProjectKeyForAdd("");
    setName("");
    setEmail("");
    setRole("developer");
    setAdminPassword("");
    setJiraAccountId("");
    setEmployeeId("");
    setManagerName("");
    setStatus("ACTIVE");
    setSendEmailReminders(true);
    await loadProjectHints();
  };

  const openEdit = async (e: Developer) => {
    setFormError(null);
    setModalMode("edit");
    setEditingId(e.id);
    setName(e.name);
    setEmail(e.email);
    setRole(e.role);
    setAdminPassword("");
    setJiraAccountId(e.jiraAccountId ?? "");
    setProjectName(e.projectName ?? "");
    setEmployeeId(e.employeeId ?? "");
    setManagerName(e.managerName ?? "");
    setStatus(e.status);
    setSendEmailReminders(e.sendEmailReminders);
    await loadProjectHints();
  };

  const closeModal = () => {
    setModalMode(null);
    setEditingId(null);
    setFormError(null);
    setAdminPassword("");
  };

  const handleSave = async () => {
    setFormError(null);
    if (!name.trim()) {
      setFormError("Name is required.");
      return;
    }
    if (!email.trim() || !isValidEmail(email)) {
      setFormError("A valid email is required.");
      return;
    }
    if (modalMode === "add" && !projectKeyForAdd.trim()) {
      setFormError("Select a project for this developer.");
      return;
    }
    if (modalMode === "add" && role === "admin" && (!adminPassword.trim() || adminPassword.trim().length < 8)) {
      setFormError("Admin password is required (min 8 characters) when role is admin.");
      return;
    }
    if (role === "admin" && adminPassword.trim().length > 0 && adminPassword.trim().length < 8) {
      setFormError("Admin password must be at least 8 characters.");
      return;
    }
    setSaving(true);
    try {
      if (modalMode === "add") {
        const key = projectKeyForAdd.trim().toUpperCase();
        await createDeveloperForProjectApi(key, {
          name: name.trim(),
          email: email.trim(),
          role,
          status,
          jiraAccountId: jiraAccountId.trim() || undefined,
          managerName: managerName.trim() || undefined,
          employeeId: employeeId.trim() || undefined,
          adminPassword: role === "admin" && adminPassword.trim() ? adminPassword.trim() : undefined,
          sendEmailReminders
        });
        setPage(1);
      } else if (modalMode === "edit" && editingId) {
        const patch: Parameters<typeof updateEngineerApi>[1] = {
          name: name.trim(),
          email: email.trim(),
          role,
          status,
          jiraAccountId: jiraAccountId.trim() === "" ? null : jiraAccountId.trim(),
          managerName: managerName.trim() === "" ? null : managerName.trim(),
          employeeId: employeeId.trim() === "" ? null : employeeId.trim(),
          sendEmailReminders
        };
        if (role === "admin" && adminPassword.trim()) {
          patch.adminPassword = adminPassword.trim();
        }
        await updateEngineerApi(editingId, {
          ...patch,
          projectName: projectName.trim() === "" ? null : projectName.trim()
        });
      }
      closeModal();
      bump();
    } catch (e) {
      setFormError(e instanceof Error ? e.message : "Failed to save");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (!window.confirm("Remove this developer from the project roster?")) return;
    try {
      await deleteEngineerApi(id);
      bump();
    } catch (e) {
      window.alert(e instanceof Error ? e.message : "Delete failed");
    }
  };

  const resetFilters = () => {
    setFilterProjectKey("");
    setFilterStatus("all");
    setFilterRole("all");
    setSearchQuery("");
    setPage(1);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <h2 className="text-xl font-semibold text-slate-900">Developers</h2>
        <button
          type="button"
          className="btn-primary shrink-0"
          onClick={() => void openAdd()}
        >
          Add developer
        </button>
      </div>

      <div className="surface-panel flex flex-col gap-3 p-3 sm:flex-row sm:flex-wrap sm:items-end">
        <label className="flex min-w-[140px] flex-1 flex-col gap-1 sm:max-w-[200px]">
          <span className="text-[11px] font-medium uppercase tracking-wide text-slate-500">Project</span>
          <select
            className="rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-sm text-slate-900 outline-none focus:border-indigo-400 focus:ring-1 focus:ring-indigo-400"
            value={filterProjectKey}
            onChange={(e) => {
              setFilterProjectKey(e.target.value);
              setPage(1);
            }}
          >
            <option value="">All</option>
            {projectHints.length === 0 && (
              <option value="" disabled>
                Load…
              </option>
            )}
            {projectHints.map((o) => (
              <option key={o.jiraKey} value={o.jiraKey}>
                {o.jiraKey}
              </option>
            ))}
          </select>
        </label>
        <ToggleGroup
          label="Status"
          value={filterStatus}
          onChange={(v) => {
            setFilterStatus(v);
            setPage(1);
          }}
          options={[
            { id: "all", label: "All" },
            { id: "active", label: "Active" },
            { id: "inactive", label: "Inactive" }
          ]}
        />
        <ToggleGroup
          label="Role"
          value={filterRole}
          onChange={(v) => {
            setFilterRole(v);
            setPage(1);
          }}
          options={[
            { id: "all", label: "All" },
            { id: "admin", label: "Admin" },
            { id: "developer", label: "Dev" }
          ]}
        />
        <label className="flex min-w-[160px] flex-[2] flex-col gap-1 sm:min-w-[200px]">
          <span className="text-[11px] font-medium uppercase tracking-wide text-slate-500">Search</span>
          <input
            className="rounded-lg border border-slate-200 px-2.5 py-2 text-sm outline-none focus:border-indigo-400 focus:ring-1 focus:ring-indigo-400"
            placeholder="Name, email, key…"
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setPage(1);
            }}
          />
        </label>
        <button
          type="button"
          className="btn-secondary text-xs sm:mb-0.5"
          onClick={resetFilters}
        >
          Reset
        </button>
      </div>

      {loading && <p className="text-sm text-slate-500">Loading developers…</p>}
      {error && <p className="text-sm text-red-600">{error}</p>}
      <section className="surface-panel space-y-3 p-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">Process adherence performance</h3>
            <p className="mt-0.5 text-xs text-slate-600">
              Percentile brackets are based on process adherence over the last {performance?.dayCount ?? 90} days, not raw output volume.
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5 text-[10px] font-medium text-slate-600">
            {performance?.startDate && performance?.endDate ? (
              <span className="rounded-md bg-slate-50 px-2 py-0.5 ring-1 ring-slate-100">
                {performance.startDate} - {performance.endDate}
              </span>
            ) : null}
            <span className="rounded-md bg-slate-50 px-2 py-0.5 ring-1 ring-slate-100">
              Cohort: {performance?.cohortSize ?? 0}
            </span>
            {!performance ? (
              <span className="rounded-md bg-slate-50 px-2 py-0.5 text-slate-600 ring-1 ring-slate-100">Coverage pending</span>
            ) : performance.coverage === "LIMITED" ? (
              <span className="rounded-md bg-amber-50 px-2 py-0.5 text-amber-800 ring-1 ring-amber-100">Limited coverage</span>
            ) : (
              <span className="rounded-md bg-emerald-50 px-2 py-0.5 text-emerald-800 ring-1 ring-emerald-100">Normal coverage</span>
            )}
          </div>
        </div>
        {performanceLoading ? <p className="text-xs text-slate-500">Loading performance rankings…</p> : null}
        {performanceError ? <p className="text-xs text-rose-600">{performanceError}</p> : null}
        {performance && !performanceLoading ? (
          <div className="grid gap-2 lg:grid-cols-3">
            <PerformerGroup title="Top performers" rows={performance.topPerformers} tone="top" />
            <PerformerGroup title="Average performers" rows={performance.averagePerformers} tone="average" />
            <PerformerGroup title="Bottom performers" rows={performance.bottomPerformers} tone="bottom" />
          </div>
        ) : null}
      </section>

      <Table headers={["Name", "Email ID", "Project key", "Status", "Role", "Send Email", "Jira account ID", "Manager", "Adherence", "Percentile", "Actions"]}>
        {(data?.rows ?? []).map((e) => {
          const perf = performanceByDeveloperId.get(e.id);
          return (
            <tr key={e.id} className="border-t border-slate-100">
              <td className="px-4 py-3 font-medium text-slate-900">{e.name}</td>
            <td className="max-w-[200px] truncate px-4 py-3 text-slate-700" title={e.email}>
              {e.email}
            </td>
            <td className="px-4 py-3">
              {e.projectKey ? (
                <span className="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-xs font-medium text-slate-800">{e.projectKey}</span>
              ) : (
                "—"
              )}
            </td>
            <td className="px-4 py-3 text-sm text-slate-700">{e.status}</td>
            <td className="px-4 py-3 text-sm capitalize text-slate-700">{e.role}</td>
            <td className="px-4 py-3 text-sm text-slate-700">{e.sendEmailReminders ? "On" : "Off"}</td>
            <td className="max-w-[160px] truncate px-4 py-3 font-mono text-xs text-slate-600" title={e.jiraAccountId ?? ""}>
              {e.jiraAccountId ?? "—"}
            </td>
            <td className="max-w-[180px] truncate px-4 py-3 text-sm text-slate-700" title={e.projectManager ?? e.managerName ?? ""}>
              {e.projectManager ?? e.managerName ?? "—"}
            </td>
            <td className="px-4 py-3">
              {perf ? (
                <PerformanceBadge row={perf} />
              ) : (
                <span className="text-xs text-slate-400">—</span>
              )}
            </td>
            <td className="px-4 py-3 text-sm text-slate-700">
              {perf ? (
                <span title={`Rank ${perf.rank} of ${performance?.cohortSize ?? "cohort"}`}>
                  P{perf.percentile}
                </span>
              ) : (
                "—"
              )}
            </td>
            <td className="space-x-2 px-4 py-3">
              <button
                type="button"
                className="text-sm font-medium text-slate-600 hover:text-slate-900"
                onClick={() => navigate(`/developers/${encodeURIComponent(e.id)}/activity`, { state: { developer: e } })}
              >
                Activity
              </button>
              <button type="button" className="text-sm font-medium text-indigo-600 hover:text-indigo-800" onClick={() => void openEdit(e)}>
                Edit
              </button>
              <button type="button" className="text-sm font-medium text-rose-600 hover:text-rose-800" onClick={() => void handleDelete(e.id)}>
                Delete
              </button>
            </td>
          </tr>
          );
        })}
      </Table>

      <div className="flex items-center justify-end gap-3">
        <button
          type="button"
          className="rounded-lg border border-slate-200 px-3 py-1.5 text-sm"
          disabled={page <= 1}
          onClick={() => setPage((p) => Math.max(1, p - 1))}
        >
          Prev
        </button>
        <span className="text-sm text-slate-600">
          Page {page} of {maxPage} ({total} total)
        </span>
        <button
          type="button"
          className="rounded-lg border border-slate-200 px-3 py-1.5 text-sm"
          disabled={page >= maxPage}
          onClick={() => setPage((p) => p + 1)}
        >
          Next
        </button>
      </div>

      {modalMode && (
        <div className="fixed inset-0 z-10 grid place-items-center bg-black/20 p-4">
          <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl bg-white p-5 shadow-xl">
            <h3 className="font-semibold text-lg text-slate-900">{modalMode === "add" ? "Add developer" : "Edit developer"}</h3>
            {formError && <p className="mt-2 text-sm text-red-600">{formError}</p>}
            <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
              {modalMode === "add" && (
                <div className="md:col-span-2">
                  <label className="text-xs font-medium text-slate-600">Project *</label>
                  <select
                    className="mt-1 w-full rounded-lg border border-slate-200 p-2"
                    value={projectKeyForAdd}
                    onChange={(e) => setProjectKeyForAdd(e.target.value)}
                  >
                    <option value="">Select project…</option>
                    {projectHints.map((o) => (
                      <option key={o.jiraKey} value={o.jiraKey}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <input className="rounded-lg border p-2" placeholder="Name *" value={name} onChange={(e) => setName(e.target.value)} />
              <input className="rounded-lg border p-2" placeholder="Email *" value={email} onChange={(e) => setEmail(e.target.value)} />
              <div className="md:col-span-2">
                <label className="text-xs font-medium text-slate-600">Role</label>
                <select
                  className="mt-1 w-full rounded-lg border p-2"
                  value={role}
                  onChange={(e) => setRole(e.target.value as "admin" | "developer")}
                >
                  <option value="developer">Developer (default)</option>
                  <option value="admin">Admin</option>
                </select>
              </div>
              {role === "admin" && (
                <div className="md:col-span-2">
                  <label className="text-xs font-medium text-slate-600">
                    {modalMode === "edit" ? "New password (optional unless promoting to admin)" : "Password * (min 8 characters)"}
                  </label>
                  <input
                    className="mt-1 w-full rounded-lg border p-2"
                    type="password"
                    autoComplete="new-password"
                    placeholder="••••••••"
                    value={adminPassword}
                    onChange={(e) => setAdminPassword(e.target.value)}
                  />
                </div>
              )}
              <input
                className="rounded-lg border p-2"
                placeholder="Jira account ID (optional)"
                value={jiraAccountId}
                onChange={(e) => setJiraAccountId(e.target.value)}
              />
              {modalMode === "edit" && (
                <input
                  className="rounded-lg border p-2 md:col-span-2"
                  placeholder="Project key or name (optional)"
                  value={projectName}
                  onChange={(e) => setProjectName(e.target.value)}
                  list={projectHintListId}
                />
              )}
              <input
                className="rounded-lg border p-2"
                placeholder="Employee ID (optional)"
                value={employeeId}
                onChange={(e) => setEmployeeId(e.target.value)}
              />
              <input
                className="rounded-lg border p-2"
                placeholder="Manager name (optional)"
                value={managerName}
                onChange={(e) => setManagerName(e.target.value)}
              />
              <select className="rounded-lg border p-2" value={status} onChange={(e) => setStatus(e.target.value as "ACTIVE" | "INACTIVE")}>
                <option value="ACTIVE">ACTIVE</option>
                <option value="INACTIVE">INACTIVE</option>
              </select>
              <label className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-700 md:col-span-2">
                <input
                  type="checkbox"
                  className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                  checked={sendEmailReminders}
                  onChange={(e) => setSendEmailReminders(e.target.checked)}
                />
                Send missing-log reminder emails
              </label>
              <datalist id={projectHintListId}>
                {projectHints.map((o) => (
                  <option key={o.jiraKey} value={o.jiraKey}>
                    {o.label}
                  </option>
                ))}
              </datalist>
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" className="rounded-lg border px-3 py-2" onClick={closeModal}>
                Cancel
              </button>
              <button
                type="button"
                className="btn-primary disabled:opacity-50"
                disabled={saving}
                onClick={() => void handleSave()}
              >
                {saving ? "Saving…" : "Save"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function PerformerGroup({ title, rows, tone }: { title: string; rows: DeveloperPerformanceRow[]; tone: "top" | "average" | "bottom" }) {
  return (
    <div className={clsx("rounded-xl border px-3 py-2", performerGroupClasses(tone))}>
      <p className="text-[10px] font-bold uppercase tracking-wide opacity-75">{title}</p>
      <div className="mt-2 space-y-1.5">
        {rows.length ? (
          rows.map((row) => (
            <div key={`${title}-${row.developerId}`} className="flex items-center justify-between gap-2 rounded-lg bg-white/70 px-2 py-1.5">
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-slate-900">{row.name || "Unnamed developer"}</p>
                <p className="truncate text-[11px] text-slate-500">
                  {row.projectKey || "No project"} · Rank {row.rank} · P{row.percentile}
                </p>
              </div>
              <span className="shrink-0 text-sm font-bold text-slate-900">{row.adherenceScore}</span>
            </div>
          ))
        ) : (
          <p className="text-xs text-slate-500">No performers in this cohort.</p>
        )}
      </div>
    </div>
  );
}

function performerGroupClasses(tone: "top" | "average" | "bottom"): string {
  if (tone === "top") return "border-emerald-100 bg-emerald-50";
  if (tone === "bottom") return "border-rose-100 bg-rose-50";
  return "border-slate-100 bg-slate-50";
}

function PerformanceBadge({ row }: { row: DeveloperPerformanceRow }) {
  return (
    <div className="flex flex-col gap-1">
      <span className={clsx("w-fit rounded-md px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide", bracketClasses(row.bracket))}>
        {bracketLabel(row.bracket)}
      </span>
      <span className="text-xs font-semibold text-slate-800">{row.adherenceScore}/100</span>
    </div>
  );
}

function bracketLabel(bracket: DeveloperPerformanceRow["bracket"]): string {
  if (bracket === "TOP") return "Top";
  if (bracket === "ABOVE_AVERAGE") return "Above avg";
  if (bracket === "AVERAGE") return "Average";
  if (bracket === "BELOW_AVERAGE") return "Below avg";
  if (bracket === "BOTTOM") return "Bottom";
  return "Limited";
}

function bracketClasses(bracket: DeveloperPerformanceRow["bracket"]): string {
  if (bracket === "TOP") return "bg-emerald-100 text-emerald-800";
  if (bracket === "ABOVE_AVERAGE") return "bg-teal-100 text-teal-800";
  if (bracket === "AVERAGE") return "bg-slate-100 text-slate-700";
  if (bracket === "BELOW_AVERAGE") return "bg-orange-100 text-orange-800";
  if (bracket === "BOTTOM") return "bg-rose-100 text-rose-800";
  return "bg-amber-100 text-amber-800";
}
