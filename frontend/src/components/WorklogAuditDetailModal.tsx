import clsx from "clsx";
import { Fragment, useEffect, useMemo, useState, type ReactNode } from "react";
import { X } from "lucide-react";
import {
  fetchWorklogAuditDailySummary,
  fetchWorklogAuditDetail,
  type WorklogAuditDailyCell,
  type WorklogNotification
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

function parseLocalDate(iso: string): Date {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d);
}

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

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

function auditDayClasses(a: WorklogAuditDailyCell["activity"]): string {
  switch (a) {
    case "VALID":
      return "bg-emerald-500 text-white ring-1 ring-inset ring-white/20";
    case "SUSPICIOUS":
      return "bg-rose-600 text-white ring-1 ring-inset ring-white/20";
    case "NO_COMMENT":
      return "bg-amber-400 text-amber-950 ring-1 ring-inset ring-amber-900/15";
    case "LLM_ERROR":
      return "bg-slate-300 text-slate-900 ring-1 ring-inset ring-slate-400/40";
    default:
      return "bg-slate-100 text-slate-400 ring-1 ring-slate-200";
  }
}

function auditDaySymbol(a: WorklogAuditDailyCell["activity"]): string {
  switch (a) {
    case "VALID":
      return "✓";
    case "SUSPICIOUS":
      return "!";
    case "NO_COMMENT":
      return "?";
    case "LLM_ERROR":
      return "◇";
    default:
      return "—";
  }
}

export function WorklogAuditDetailModal({ open, onClose, auditId, authorAccountId, authorName, projectKey }: Props) {
  const [detail, setDetail] = useState<WorklogNotification | null>(null);
  const [daily, setDaily] = useState<WorklogAuditDailyCell[]>([]);
  const [range, setRange] = useState<{ start: string | null; end: string | null }>({ start: null, end: null });
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !auditId) {
      setDetail(null);
      setDaily([]);
      setErr(null);
      return;
    }
    let cancelled = false;
    (async () => {
      setLoading(true);
      setErr(null);
      try {
        const [d, sum] = await Promise.all([
          fetchWorklogAuditDetail(auditId),
          fetchWorklogAuditDailySummary({
            authorAccountId,
            projectKey: projectKey.trim() || undefined,
            days: 30
          })
        ]);
        if (!cancelled) {
          setDetail(d);
          setDaily(sum.cells);
          setRange({ start: sum.startDate, end: sum.endDate });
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
  }, [open, auditId, authorAccountId, projectKey]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const grid = useMemo(() => {
    const cells = daily;
    if (cells.length === 0) return { paddingStart: 0, items: [] as (WorklogAuditDailyCell | null)[] };
    const start = parseLocalDate(cells[0].date);
    const dow = start.getDay();
    const paddingStart = (dow + 6) % 7;
    const paddingEnd = (7 - ((paddingStart + cells.length) % 7)) % 7;
    const items: (WorklogAuditDailyCell | null)[] = [...Array(paddingStart).fill(null), ...cells, ...Array(paddingEnd).fill(null)];
    return { paddingStart, items };
  }, [daily]);

  if (!open) return null;

  const rangeLabel =
    range.start && range.end
      ? `${parseLocalDate(range.start).toLocaleDateString(undefined, { month: "short", day: "numeric" })} — ${parseLocalDate(range.end).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}`
      : "Last 30 days";

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4">
      <button type="button" className="absolute inset-0 bg-slate-900/45 backdrop-blur-[2px]" aria-label="Close" onClick={onClose} />
      <div
        role="dialog"
        aria-modal="true"
        className="relative max-h-[92vh] w-full max-w-2xl overflow-hidden rounded-xl border border-indigo-100/90 bg-white shadow-2xl"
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
                  {rangeLabel}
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
          {!loading && !err && detail && (
            <div className="space-y-5">
              <section className="surface-panel space-y-3 p-3 text-sm">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-indigo-700">This worklog</h3>
                {detail.reason?.trim() ? (
                  <div className="rounded-lg border border-amber-300/90 bg-gradient-to-br from-amber-50 via-amber-50/90 to-orange-50/70 px-3 py-3 shadow-sm ring-1 ring-amber-200/70">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-amber-900">Classification reason</p>
                    <p className="mt-1.5 text-sm font-semibold leading-relaxed text-amber-950">{detail.reason}</p>
                  </div>
                ) : null}
                <dl className="grid gap-x-3 gap-y-1.5 sm:grid-cols-2">
                  <DetailItem k="Issue" v={detail.issueKey || "—"} />
                  <DetailItem k="Worklog date" v={formatIsoDateTime(detail.started)} />
                  <DetailItem k="Audit date" v={detail.auditDate} />
                  <DetailItem k="Issue priority" v={detail.issuePriority?.trim() ? detail.issuePriority : "—"} />
                  <DetailItem k="Issue created" v={formatIsoDateTime(detail.issueCreatedAt)} />
                  <DetailItem k="Issue updated" v={formatIsoDateTime(detail.issueUpdatedAt)} />
                  <DetailItem k="Project" v={detail.projectKey || "—"} />
                  <DetailItem k="Time spent (worklog)" v={formatSecondsAsHhMm(detail.timeSpentSeconds)} />
                  <DetailItem k="Issue original estimate" v={formatSecondsAsHhMm(detail.issueExpectedTimeSeconds)} />
                  <DetailItem k="Issue time spent (total)" v={formatSecondsAsHhMm(detail.issueActualTimeSpentSeconds)} />
                  <DetailItem k="Issue remaining estimate" v={formatSecondsAsHhMm(detail.issueRemainingEstimateSeconds)} />
                  <DetailItem k="Classification" v={<Badge label={classificationLabel(detail.classification)} tone={classificationTone(detail.classification)} />} />
                  <DetailItem k="Flags" v={detail.flags.length ? detail.flags.join(", ") : "—"} />
                  <DetailItem k="Jira account" v={detail.authorAccountId || "—"} mono />
                  <DetailItem k="Worklog ID" v={detail.worklogId} mono />
                  <div className="sm:col-span-2">
                    <dt className="text-[11px] font-medium text-slate-500">Summary</dt>
                    <dd className="mt-0.5 text-slate-800">{detail.summary || "—"}</dd>
                  </div>
                  <div className="sm:col-span-2">
                    <dt className="text-[11px] font-medium text-slate-500">Issue description</dt>
                    <dd className="mt-0.5 whitespace-pre-wrap text-slate-700">{detail.description?.trim() ? detail.description : "—"}</dd>
                  </div>
                  <div className="sm:col-span-2">
                    <dt className="text-[11px] font-medium text-slate-500">Worklog comment</dt>
                    <dd className="mt-0.5 whitespace-pre-wrap text-slate-700">{detail.commentText?.trim() ? detail.commentText : "—"}</dd>
                  </div>
                </dl>
              </section>

              <section>
                <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-indigo-700">30-day quality (by day)</h3>
                <p className="mb-2 text-[11px] text-slate-600">Worst classification wins when multiple worklogs exist on the same day. Gray cells = no audited worklogs.</p>
                <div className="rounded-lg border border-slate-100 bg-slate-50/50 p-2 sm:p-3">
                  <div className="mb-2 flex items-center justify-between">
                    <span className="text-[11px] font-semibold text-slate-700">Calendar</span>
                    <span className="text-[10px] text-slate-500">{daily.length} days</span>
                  </div>
                  <div className="grid grid-cols-7 gap-1 sm:gap-1.5">
                    {WEEKDAYS.map((d) => (
                      <div key={d} className="pb-0.5 text-center text-[9px] font-semibold uppercase tracking-wide text-slate-400 sm:text-[10px]">
                        {d}
                      </div>
                    ))}
                    {grid.items.map((cell, idx) => {
                      if (!cell) {
                        return <div key={`e-${idx}`} className="aspect-square min-h-[2rem] sm:min-h-[2.35rem]" />;
                      }
                      const dt = parseLocalDate(cell.date);
                      const weekend = dt.getDay() === 0 || dt.getDay() === 6;
                      let prev: WorklogAuditDailyCell | null = null;
                      for (let j = idx - 1; j >= 0; j--) {
                        const c = grid.items[j];
                        if (c) {
                          prev = c;
                          break;
                        }
                      }
                      const monthBanner =
                        !prev || parseLocalDate(prev.date).getMonth() !== dt.getMonth() || parseLocalDate(prev.date).getFullYear() !== dt.getFullYear();

                      return (
                        <Fragment key={cell.date}>
                          {monthBanner && (
                            <div className={`col-span-7 -mx-0.5 mb-0.5 border-t border-slate-200/80 pt-1.5 ${idx === grid.paddingStart ? "mt-0 border-t-0 pt-0" : "mt-1.5"}`}>
                              <span className="text-[10px] font-semibold text-slate-500">
                                {dt.toLocaleDateString(undefined, { month: "long", year: "numeric" })}
                              </span>
                            </div>
                          )}
                          <button
                            type="button"
                            title={`${cell.date} — ${cell.activity}`}
                            className={clsx(
                              "flex aspect-square min-h-[2rem] flex-col items-center justify-center rounded-md text-[10px] font-semibold transition hover:z-10 hover:brightness-105 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 sm:min-h-[2.35rem] sm:text-[11px]",
                              auditDayClasses(cell.activity),
                              weekend && cell.activity === "NONE" ? "ring-1 ring-violet-300/60" : ""
                            )}
                          >
                            <span>{dt.getDate()}</span>
                            <span className="mt-0.5 text-[8px] font-normal opacity-90 sm:text-[9px]">{auditDaySymbol(cell.activity)}</span>
                          </button>
                        </Fragment>
                      );
                    })}
                  </div>
                </div>
                <div className="mt-2 flex flex-wrap gap-2 rounded-lg border border-slate-100 bg-white px-2 py-2 text-[10px] text-slate-600 sm:text-xs">
                  <LegendDot className="bg-emerald-500" label="Valid" />
                  <LegendDot className="bg-rose-600" label="Suspicious" />
                  <LegendDot className="bg-amber-400" label="Poor / no comment" />
                  <LegendDot className="bg-slate-300" label="LLM error" />
                  <LegendDot className="bg-slate-100 ring-1 ring-slate-200" label="No activity" />
                </div>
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

function LegendDot({ className, label }: { className: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-1">
      <span className={clsx("h-2.5 w-2.5 shrink-0 rounded-sm", className)} />
      {label}
    </span>
  );
}
