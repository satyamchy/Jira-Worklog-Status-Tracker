import { useCallback, useEffect, useState } from "react";
import type { Project } from "../types/dashboard";
import { Table } from "../components/Table";
import { useAsync } from "../hooks/useAsync";
import {
  createProjectApi,
  deleteProjectApi,
  fetchProjectsList,
  syncProject,
  updateProjectApi,
  validateProjectJiraApi
} from "../api/projectsEngineersApi";

type ModalMode = "add" | "edit";

export function ProjectsPage() {
  const [modalMode, setModalMode] = useState<ModalMode | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [projectName, setProjectName] = useState("");
  const [projectKey, setProjectKey] = useState("");
  const [managerName, setManagerName] = useState("");
  const [startedDate, setStartedDate] = useState("");
  const [description, setDescription] = useState("");
  const [jiraUrl, setJiraUrl] = useState("");
  const [jiraEmail, setJiraEmail] = useState("");
  const [jiraApiToken, setJiraApiToken] = useState("");
  const [keyCheckState, setKeyCheckState] = useState<"idle" | "checking" | "valid" | "invalid">("idle");
  const [keyCheckMessage, setKeyCheckMessage] = useState<string | null>(null);
  const [syncing, setSyncing] = useState<Record<string, boolean>>({});
  const [syncMsg, setSyncMsg] = useState<Record<string, string | null>>({});
  const [selectedProject, setSelectedProject] = useState<Project | null>(null);

  const load = useCallback(() => fetchProjectsList(), [refreshKey]);
  const { data: projects, loading, error } = useAsync(load, [refreshKey]);

  const bump = () => setRefreshKey((k) => k + 1);

  const resetForm = () => {
    setProjectName("");
    setProjectKey("");
    setManagerName("");
    setStartedDate("");
    setDescription("");
    setJiraUrl("");
    setJiraEmail("");
    setJiraApiToken("");
    setFormError(null);
    setEditingId(null);
    setKeyCheckState("idle");
    setKeyCheckMessage(null);
  };

  const openAdd = () => {
    resetForm();
    setModalMode("add");
  };

  const openEdit = (p: Project) => {
    setFormError(null);
    setModalMode("edit");
    setEditingId(p.id);
    setProjectName(p.name);
    setProjectKey(p.jiraKey);
    setManagerName(p.managerName);
    setStartedDate(p.startedDate ?? "");
    setDescription(p.description ?? "");
    setJiraUrl(p.jiraUrl ?? "");
    setJiraEmail(p.jiraEmail ?? "");
    setJiraApiToken("");
  };

  const openDetails = (p: Project) => {
    setSelectedProject(p);
  };

  const closeDetails = () => {
    setSelectedProject(null);
  };

  const closeModal = () => {
    setModalMode(null);
    resetForm();
  };

  useEffect(() => {
    if (modalMode !== "add") return;
    const key = projectKey.trim().toUpperCase();
    const url = jiraUrl.trim();
    const email = jiraEmail.trim();
    const token = jiraApiToken.trim();
    if (!key || !url || !email || !token) {
      setKeyCheckState("idle");
      setKeyCheckMessage(null);
      return;
    }
    setKeyCheckState("checking");
    setKeyCheckMessage("Validating Jira URL, credentials, and project key…");
    const timer = setTimeout(() => {
      void (async () => {
        try {
          const status = await validateProjectJiraApi({
            projectKey: key,
            jiraUrl: url,
            jiraEmail: email,
            jiraApiToken: token
          });
          if (status.existsInDb) {
            setKeyCheckState("invalid");
            setKeyCheckMessage(`Project key '${key}' already exists in the database.`);
            return;
          }
          if (!status.jiraCheckSuccess || !status.existsInJira) {
            setKeyCheckState("invalid");
            setKeyCheckMessage(status.message ?? "Could not verify project in Jira with these credentials.");
            return;
          }
          setKeyCheckState("valid");
          setKeyCheckMessage("Jira connection verified. Project key exists and is available to add.");
        } catch (e) {
          setKeyCheckState("invalid");
          setKeyCheckMessage(e instanceof Error ? e.message : "Validation failed");
        }
      })();
    }, 2000);
    return () => clearTimeout(timer);
  }, [projectKey, jiraUrl, jiraEmail, jiraApiToken, modalMode]);

  const handleSave = async () => {
    setFormError(null);
    setSaving(true);
    try {
      const started = startedDate.trim() === "" ? null : startedDate.trim();
      if (modalMode === "add") {
        if (keyCheckState !== "valid") {
          setFormError("Wait for a successful Jira validation (all four fields) before saving.");
          setSaving(false);
          return;
        }
        const key = projectKey.trim().toUpperCase();
        await createProjectApi({
          projectName: projectName.trim(),
          projectKey: key,
          jiraUrl: jiraUrl.trim(),
          jiraEmail: jiraEmail.trim(),
          jiraApiToken: jiraApiToken.trim(),
          managerName: managerName.trim() || null,
          startedDate: started,
          description: description.trim() || null
        });
      } else if (modalMode === "edit" && editingId) {
        const patch: Parameters<typeof updateProjectApi>[1] = {
          projectName: projectName.trim(),
          managerName: managerName.trim() || null,
          startedDate: started,
          description: description.trim() || null
        };
        if (jiraUrl.trim()) patch.jiraUrl = jiraUrl.trim();
        if (jiraEmail.trim()) patch.jiraEmail = jiraEmail.trim();
        if (jiraApiToken.trim()) patch.jiraApiToken = jiraApiToken.trim();
        await updateProjectApi(editingId, patch);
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
    if (!window.confirm("Delete this project? Engineers linked by Jira key must be reassigned first.")) return;
    try {
      await deleteProjectApi(id);
      bump();
    } catch (e) {
      window.alert(e instanceof Error ? e.message : "Delete failed");
    }
  };

  const handleSync = async (projectKeyToSync: string, hasCreds?: boolean) => {
    if (!hasCreds) {
      setSyncMsg((m) => ({
        ...m,
        [projectKeyToSync]: "Add Jira URL, email, and API token for this project before syncing."
      }));
      return;
    }
    setSyncing((s) => ({ ...s, [projectKeyToSync]: true }));
    setSyncMsg((m) => ({ ...m, [projectKeyToSync]: null }));
    try {
      const r = await syncProject(projectKeyToSync);
      setSyncMsg((m) => ({ ...m, [projectKeyToSync]: `Synced successfully (${r.lastSuccessfulSyncAt})` }));
      bump(); // refresh list to get lastSyncedAt
    } catch (e) {
      setSyncMsg((m) => ({ ...m, [projectKeyToSync]: e instanceof Error ? e.message : "Sync failed" }));
    } finally {
      setSyncing((s) => ({ ...s, [projectKeyToSync]: false }));
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-xl font-semibold text-slate-800">Project Management</h2>
        <button type="button" className="btn-primary" onClick={openAdd}>
          Add Project
        </button>
      </div>
      {loading && <p className="text-sm text-slate-500">Loading projects…</p>}
      {error && <p className="text-sm text-red-600">{error}</p>}
      <div className="grid md:grid-cols-3 gap-4">
        {(projects ?? []).map((p) => (
          <div key={p.id} className="rounded-2xl bg-white p-4 shadow-soft border border-slate-100">
            <h3 className="font-semibold">{p.name}</h3>
            <p className="text-sm text-slate-500 mt-1">Key: {p.jiraKey}</p>
            <p className="text-sm text-slate-500">Manager: {p.managerName || "—"}</p>
            <p className="text-sm text-slate-500">Started: {p.startedDate ?? "—"}</p>
            <p className="text-sm text-slate-500">Active engineers: {p.activeEngineerCount}</p>
          </div>
        ))}
      </div>
      <Table
        headers={["Project name", "Key", "Manager", "Started", "Description", "Active engineers", "Sync", "Actions"]}
      >
        {(projects ?? []).map((p) => (
          <tr key={p.id} className="border-t border-slate-100">
            <td className="px-4 py-3">{p.name}</td>
            <td className="px-4 py-3">{p.jiraKey}</td>
            <td className="px-4 py-3">{p.managerName || "—"}</td>
            <td className="px-4 py-3">{p.startedDate ?? "—"}</td>
            <td className="px-4 py-3 max-w-xs truncate" title={p.description ?? ""}>
              {p.description || "—"}
            </td>
            <td className="px-4 py-3">{p.activeEngineerCount}</td>
            <td className="px-4 py-3">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  className="text-slate-700 text-sm disabled:opacity-50"
                  onClick={() => void handleSync(p.jiraKey, p.jiraCredentialsSet)}
                  disabled={Boolean(syncing[p.jiraKey]) || !p.jiraCredentialsSet}
                  title={p.lastSyncedAt ? `Last synced: ${p.lastSyncedAt}` : "Not synced yet"}
                >
                  {syncing[p.jiraKey] ? "Syncing..." : "Sync"}
                </button>
                <MiniSyncChart lastSyncedAt={p.lastSyncedAt ?? null} />
              </div>
              {p.lastSyncedAt && (
                <div className="mt-1 text-xs text-slate-500">Last: {new Date(p.lastSyncedAt).toLocaleString()}</div>
              )}
              {syncMsg[p.jiraKey] && (
                <div className="mt-1 text-xs text-slate-600">{syncMsg[p.jiraKey]}</div>
              )}
            </td>
            <td className="px-4 py-3">
              <button type="button" className="text-blue-600 text-sm" onClick={() => openDetails(p)}>
                View
              </button>
            </td>
          </tr>
        ))}
      </Table>
      {selectedProject && (
        <div className="fixed inset-0 bg-black/20 grid place-items-center p-4 z-10">
          <div className="w-full max-w-lg rounded-2xl bg-white p-5 shadow-soft">
            <h3 className="font-semibold text-lg">Project Details</h3>
            <div className="mt-3 grid grid-cols-2 gap-3 text-sm">
              <p><span className="text-slate-500">Name:</span> {selectedProject.name}</p>
              <p><span className="text-slate-500">Key:</span> {selectedProject.jiraKey}</p>
              <p><span className="text-slate-500">Manager:</span> {selectedProject.managerName || "—"}</p>
              <p><span className="text-slate-500">Started:</span> {selectedProject.startedDate ?? "—"}</p>
              <p className="col-span-2"><span className="text-slate-500">Description:</span> {selectedProject.description || "—"}</p>
              <p><span className="text-slate-500">Active engineers:</span> {selectedProject.activeEngineerCount}</p>
              <p><span className="text-slate-500">Last sync:</span> {selectedProject.lastSyncedAt ? new Date(selectedProject.lastSyncedAt).toLocaleString() : "—"}</p>
              <p className="col-span-2"><span className="text-slate-500">Jira URL:</span> {selectedProject.jiraUrl || "—"}</p>
              <p className="col-span-2"><span className="text-slate-500">Jira email:</span> {selectedProject.jiraEmail || "—"}</p>
              <p className="col-span-2"><span className="text-slate-500">Jira token stored:</span> {selectedProject.jiraCredentialsSet ? "Yes" : "No"}</p>
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                className="rounded-lg border px-3 py-2"
                onClick={() => {
                  closeDetails();
                  openEdit(selectedProject);
                }}
              >
                Edit
              </button>
              <button
                type="button"
                className="rounded-lg border border-red-200 text-red-600 px-3 py-2"
                onClick={() => {
                  void handleDelete(selectedProject.id);
                  closeDetails();
                }}
              >
                Delete
              </button>
              <button type="button" className="rounded-lg border px-3 py-2" onClick={closeDetails}>
                Close
              </button>
            </div>
          </div>
        </div>
      )}
      {modalMode && (
        <div className="fixed inset-0 bg-black/20 grid place-items-center p-4 z-10">
          <div className="w-full max-w-xl rounded-2xl bg-white p-5 shadow-soft max-h-[90vh] overflow-y-auto">
            <h3 className="font-semibold text-lg">{modalMode === "add" ? "Add project" : "Edit project"}</h3>
            {modalMode === "edit" && (
              <p className="text-sm text-slate-500 mt-1">
                Project key cannot be changed here. Update Jira URL/email or enter a new API token to replace the stored one.
              </p>
            )}
            {formError && <p className="mt-2 text-sm text-red-600">{formError}</p>}
            <div className="mt-3 grid grid-cols-1 md:grid-cols-2 gap-3">
              <input
                className="rounded-lg border p-2 h-10"
                placeholder="Project name"
                value={projectName}
                onChange={(e) => setProjectName(e.target.value)}
              />
              
              {modalMode === "add" && (
                <>
                  <input
                    className="rounded-lg border p-2 h-10 md:col-span-2"
                    placeholder="Jira site URL (e.g. https://your-domain.atlassian.net)"
                    type="url"
                    value={jiraUrl}
                    onChange={(e) => {
                      setJiraUrl(e.target.value);
                      setKeyCheckState("idle");
                    }}
                  />
                  <input
                    className="rounded-lg border p-2 h-10 md:col-span-2"
                    placeholder="Jira account email"
                    type="email"
                    autoComplete="off"
                    value={jiraEmail}
                    onChange={(e) => {
                      setJiraEmail(e.target.value);
                      setKeyCheckState("idle");
                    }}
                  />
                  <input
                    className="rounded-lg border p-2 h-10 md:col-span-2"
                    placeholder="Jira API token"
                    type="password"
                    autoComplete="new-password"
                    value={jiraApiToken}
                    onChange={(e) => {
                      setJiraApiToken(e.target.value);
                      setKeyCheckState("idle");
                    }}
                  />
                </>
              )}
              <div className="flex items-stretch gap-2 md:col-span-2">
                <input
                  className="rounded-lg border p-2 h-10 flex-1"
                  placeholder="Project key (e.g. LOTUS)"
                  value={projectKey}
                  onChange={(e) => {
                    setProjectKey(e.target.value);
                    if (modalMode === "add") {
                      setKeyCheckState("idle");
                      setKeyCheckMessage(null);
                    }
                  }}
                  disabled={modalMode === "edit"}
                />
                {modalMode === "add" && (
                  <div className="rounded-lg border px-3 h-10 text-sm whitespace-nowrap flex items-center bg-slate-50 text-slate-600">
                    {keyCheckState === "checking" ? "Validating…" : "Auto validate"}
                  </div>
                )}
              </div>
              {modalMode === "edit" && (
                <>
                  <input
                    className="rounded-lg border p-2 h-10 md:col-span-2"
                    placeholder="Jira site URL"
                    type="url"
                    value={jiraUrl}
                    onChange={(e) => setJiraUrl(e.target.value)}
                  />
                  <input
                    className="rounded-lg border p-2 h-10 md:col-span-2"
                    placeholder="Jira account email"
                    type="email"
                    value={jiraEmail}
                    onChange={(e) => setJiraEmail(e.target.value)}
                  />
                  <input
                    className="rounded-lg border p-2 h-10 md:col-span-2"
                    placeholder="New API token (optional — leave blank to keep current)"
                    type="password"
                    autoComplete="new-password"
                    value={jiraApiToken}
                    onChange={(e) => setJiraApiToken(e.target.value)}
                  />
                </>
              )}
              <input
                className="rounded-lg border p-2 h-10"
                placeholder="Manager name"
                value={managerName}
                onChange={(e) => setManagerName(e.target.value)}
              />
              <input
                className="rounded-lg border p-2 h-10"
                type="date"
                placeholder="Started date"
                value={startedDate}
                onChange={(e) => setStartedDate(e.target.value)}
              />
              <textarea
                className="rounded-lg border p-2 md:col-span-2 min-h-[80px]"
                placeholder="Description"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </div>
            {modalMode === "add" && keyCheckMessage && (
              <p
                className={`mt-2 text-sm ${
                  keyCheckState === "valid" ? "text-emerald-700" : keyCheckState === "checking" ? "text-slate-500" : "text-red-600"
                }`}
              >
                {keyCheckMessage}
              </p>
            )}
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" className="rounded-lg border px-3 py-2" onClick={closeModal}>
                Cancel
              </button>
              <button
                type="button"
                className="rounded-lg bg-blue-600 text-white px-3 py-2 disabled:opacity-50"
                disabled={
                  saving ||
                  !projectName.trim() ||
                  (modalMode === "add" &&
                    (!projectKey.trim() || !jiraUrl.trim() || !jiraEmail.trim() || !jiraApiToken.trim() || keyCheckState !== "valid"))
                }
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

function MiniSyncChart({ lastSyncedAt }: { lastSyncedAt: string | null }) {
  const minutesSinceSync = lastSyncedAt ? (Date.now() - new Date(lastSyncedAt).getTime()) / (1000 * 60) : Number.POSITIVE_INFINITY;
  const freshness = Number.isFinite(minutesSinceSync) ? Math.max(0, 100 - minutesSinceSync / 10) : 0;
  const bars = [
    Math.max(15, freshness * 0.6),
    Math.max(20, freshness * 0.8),
    Math.max(25, freshness)
  ];
  return (
    <div className="flex items-end gap-1 h-6">
      {bars.map((b, i) => (
        <div key={i} className="w-1.5 rounded bg-blue-300" style={{ height: `${Math.min(24, Math.round(b / 4))}px` }} />
      ))}
    </div>
  );
}
