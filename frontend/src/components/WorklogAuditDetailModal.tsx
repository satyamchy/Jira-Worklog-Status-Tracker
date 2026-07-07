import clsx from "clsx";
import { useEffect, useState, type ReactNode } from "react";
import { ExternalLink, X } from "lucide-react";
import {
  fetchWorklogAuditDetail,
  type WorklogAuditDetailResponse,
  type WorklogTicketWorklog
} from "../api/notificationsApi";
import { Badge } from "./Badge";
import { formatIsoDateTime, formatSecondsAsHhMm } from "../utils/formatDuration";

type Props = {
  open: boolean;
  onClose: () => void;
  auditId: string | null;
  authorAccountId: string;
  authorName: string;
  projectKey: string;
};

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

function alignmentLabel(value?: string | null): string {
  if (value === "CHILD_TICKET") return "Child ticket";
  if (value === "PARENT_TICKET") return "Parent ticket";
  if (value === "BOTH") return "Child and parent";
  if (value === "UNRELATED") return "Unrelated";
  return "—";
}

export function WorklogAuditDetailModal({ open, onClose, auditId, authorAccountId, authorName, projectKey }: Props) {
  const [detail, setDetail] = useState<WorklogAuditDetailResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !auditId) {
      setDetail(null);
      setErr(null);
      return;
    }
    let cancelled = false;
    (async () => {
      setLoading(true);
      setErr(null);
      try {
        const d = await fetchWorklogAuditDetail(auditId);
        if (!cancelled) {
          setDetail(d);
        }
      } catch (e) {
        if (!cancelled) setErr(e instanceof Error ? e.message : "Failed to load");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, auditId]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  const audit = detail?.audit ?? null;
  const ticket = detail?.ticket ?? null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4">
      <button type="button" className="absolute inset-0 bg-slate-900/45 backdrop-blur-[2px]" aria-label="Close" onClick={onClose} />
      <div
        role="dialog"
        aria-modal="true"
        className="relative max-h-[92vh] w-full max-w-4xl overflow-hidden rounded-xl border border-indigo-100/90 bg-white shadow-2xl"
      >
        <div className="border-b border-indigo-100/80 bg-gradient-to-r from-indigo-50/90 to-white px-4 py-3 sm:px-5">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-indigo-600">Worklog audit</p>
              <h2 className="truncate text-base font-semibold text-slate-900 sm:text-lg">{authorName}</h2>
              <p className="truncate font-mono text-xs text-slate-600">{authorAccountId}</p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                <span className="rounded-md bg-white px-2 py-0.5 text-[10px] font-medium text-slate-700 ring-1 ring-indigo-100 sm:text-xs">
                  Project {projectKey || "—"}
                </span>
                <span className="rounded-md bg-indigo-600/10 px-2 py-0.5 text-[10px] font-medium text-indigo-800 ring-1 ring-indigo-200/60 sm:text-xs">
                  Ticket review
                </span>
              </div>
            </div>
            <button type="button" className="shrink-0 rounded-lg border border-slate-200 bg-white p-1.5 text-slate-500 hover:bg-slate-50" onClick={onClose} aria-label="Close">
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="max-h-[calc(92vh-8rem)] overflow-y-auto px-4 py-3 sm:px-5 sm:py-4">
          {loading && (
            <div className="flex flex-col items-center gap-2 py-12 text-slate-500">
              <div className="h-8 w-8 animate-spin rounded-full border-2 border-indigo-200 border-t-indigo-600" />
              <p className="text-xs">Loading audit…</p>
            </div>
          )}
          {err && !loading && <div className="rounded-lg border border-rose-100 bg-rose-50 px-3 py-2 text-sm text-rose-800">{err}</div>}
          {!loading && !err && detail && audit && ticket && (
            <div className="space-y-5">
              {detail.warnings.length ? (
                <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                  Live Jira details could not be fully loaded. Showing stored audit context where needed.
                </div>
              ) : null}

              <section className="surface-panel space-y-3 p-3 text-sm">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0">
                    <h3 className="text-xs font-semibold uppercase tracking-wide text-indigo-700">Ticket</h3>
                    <p className="mt-1 font-mono text-xs font-semibold text-slate-600">{ticket.issueKey || audit.issueKey || "—"}</p>
                    <p className="mt-1 text-base font-semibold text-slate-900">{ticket.summary || audit.summary || "—"}</p>
                  </div>
                  {ticket.ticketUrl ? (
                    <a
                      className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-indigo-100 bg-indigo-50 px-2.5 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
                      href={ticket.ticketUrl}
                      target="_blank"
                      rel="noreferrer"
                    >
                      Open in Jira <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  ) : null}
                </div>
                <dl className="grid gap-x-3 gap-y-1.5 sm:grid-cols-2">
                  <DetailItem k="Parent ticket" v={ticket.parentIssueKey ? `${ticket.parentIssueKey} ${ticket.parentSummary ? `- ${ticket.parentSummary}` : ""}` : "—"} />
                  <DetailItem k="Status" v={ticket.status || "—"} />
                  <DetailItem k="Priority" v={ticket.priority?.trim() ? ticket.priority : "—"} />
                  <DetailItem k="Assignee" v={ticket.assigneeName || "—"} />
                  <DetailItem k="Created" v={formatIsoDateTime(ticket.createdAt)} />
                  <DetailItem k="Updated" v={formatIsoDateTime(ticket.updatedAt)} />
                  <DetailItem k="Original estimate" v={formatSecondsAsHhMm(ticket.expectedTimeSeconds)} />
                  <DetailItem k="Total time spent" v={formatSecondsAsHhMm(ticket.actualTimeSpentSeconds)} />
                  <DetailItem k="Remaining estimate" v={formatSecondsAsHhMm(ticket.remainingEstimateSeconds)} />
                  <DetailItem k="Reporter" v={ticket.reporterName || "—"} />
                  <div className="sm:col-span-2">
                    <dt className="text-[11px] font-medium text-slate-500">Description</dt>
                    <dd className="mt-0.5 max-h-40 overflow-y-auto whitespace-pre-wrap rounded-lg bg-slate-50 px-3 py-2 text-slate-700">
                      {ticket.description?.trim() ? ticket.description : audit.description?.trim() ? audit.description : "—"}
                    </dd>
                  </div>
                </dl>
              </section>

              <section className="surface-panel space-y-3 p-3 text-sm">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-indigo-700">This worklog</h3>
                {audit.reason?.trim() ? (
                  <div className="rounded-lg border border-amber-300/90 bg-gradient-to-br from-amber-50 via-amber-50/90 to-orange-50/70 px-3 py-3 shadow-sm ring-1 ring-amber-200/70">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-amber-900">Classification reason</p>
                    <p className="mt-1.5 text-sm font-semibold leading-relaxed text-amber-950">{audit.reason}</p>
                  </div>
                ) : null}
                <dl className="grid gap-x-3 gap-y-1.5 sm:grid-cols-2">
                  <DetailItem k="Issue" v={audit.issueKey || "—"} />
                  <DetailItem k="Worklog date" v={formatIsoDateTime(audit.started)} />
                  <DetailItem k="Audit date" v={audit.auditDate} />
                  <DetailItem k="Project" v={audit.projectKey || "—"} />
                  <DetailItem k="Time spent" v={formatSecondsAsHhMm(audit.timeSpentSeconds)} />
                  <DetailItem k="Classification" v={<Badge label={classificationLabel(audit.classification)} tone={classificationTone(audit.classification)} />} />
                  <DetailItem k="Flags" v={audit.flags.length ? audit.flags.join(", ") : "—"} />
                  <DetailItem k="LLM quality" v={audit.llmQualityScore == null ? "—" : `${audit.llmQualityScore}/100`} />
                  <DetailItem k="LLM confidence" v={audit.llmConfidence == null ? "—" : `${audit.llmConfidence}/100`} />
                  <DetailItem k="Alignment" v={alignmentLabel(audit.llmAlignment)} />
                  <DetailItem k="Review signals" v={audit.llmSignals.length ? audit.llmSignals.join(", ") : "—"} />
                  <DetailItem k="LLM model" v={audit.llmModel || "—"} />
                  <DetailItem k="LLM reviewed" v={formatIsoDateTime(audit.llmReviewedAt ?? "")} />
                  <DetailItem k="Jira account" v={audit.authorAccountId || "—"} mono />
                  <DetailItem k="Worklog ID" v={audit.worklogId} mono />
                  <div className="sm:col-span-2">
                    <dt className="text-[11px] font-medium text-slate-500">Log note</dt>
                    <dd className="mt-0.5 whitespace-pre-wrap text-slate-700">{audit.commentText?.trim() ? audit.commentText : "—"}</dd>
                  </div>
                </dl>
              </section>

              <section className="surface-panel space-y-3 p-3 text-sm">
                <div className="flex items-center justify-between gap-3">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-indigo-700">Ticket worklogs</h3>
                  <span className="text-[11px] text-slate-500">{detail.worklogs.length} entries</span>
                </div>
                {detail.worklogs.length ? (
                  <div className="max-h-72 space-y-2 overflow-y-auto">
                    {detail.worklogs.map((log) => (
                      <WorklogCard key={log.worklogId} log={log} selected={log.worklogId === audit.worklogId} />
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-slate-500">No worklogs available for this ticket.</p>
                )}
              </section>

              <section className="surface-panel space-y-3 p-3 text-sm">
                <div className="flex items-center justify-between gap-3">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-indigo-700">Ticket comments</h3>
                  <span className="text-[11px] text-slate-500">{detail.comments.length} comments</span>
                </div>
                {detail.comments.length ? (
                  <div className="max-h-72 space-y-2 overflow-y-auto">
                    {detail.comments.map((comment) => (
                      <div key={comment.id} className="rounded-lg border border-slate-100 bg-white px-3 py-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="text-xs font-semibold text-slate-900">{comment.authorName || "Unknown"}</p>
                          <p className="text-[10px] text-slate-500">{formatIsoDateTime(comment.created ?? "")}</p>
                        </div>
                        <p className="mt-1 whitespace-pre-wrap text-xs leading-relaxed text-slate-700">{comment.body?.trim() || "—"}</p>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-slate-500">No comments available for this ticket.</p>
                )}
              </section>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function DetailItem({ k, v, mono }: { k: string; v: ReactNode; mono?: boolean }) {
  return (
    <div className="min-w-0">
      <dt className="text-[11px] font-medium text-slate-500">{k}</dt>
      <dd className={clsx("mt-0.5 text-slate-900", mono && "font-mono text-xs break-all")}>{v}</dd>
    </div>
  );
}

function WorklogCard({ log, selected }: { log: WorklogTicketWorklog; selected: boolean }) {
  return (
    <div className={clsx("rounded-lg border px-3 py-2", selected ? "border-indigo-200 bg-indigo-50/80" : "border-slate-100 bg-white")}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-xs font-semibold text-slate-900">{log.authorName || "Unknown"}</p>
          <p className="font-mono text-[10px] text-slate-500">{log.worklogId}</p>
        </div>
        <div className="text-right">
          <p className="text-xs font-semibold text-slate-700">{formatSecondsAsHhMm(log.timeSpentSeconds)}</p>
          <p className="text-[10px] text-slate-500">{formatIsoDateTime(log.started)}</p>
        </div>
      </div>
      <p className="mt-2 whitespace-pre-wrap text-xs leading-relaxed text-slate-700">{log.commentText?.trim() || "—"}</p>
      {selected ? <p className="mt-1 text-[10px] font-semibold uppercase tracking-wide text-indigo-700">Selected worklog</p> : null}
    </div>
  );
}

