import clsx from "clsx";
import { Fragment, useEffect, useMemo, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { fetchDeveloperActivity, type DeveloperActivityCell, type DeveloperActivityResponse } from "../api/notificationsApi";
import { fetchEngineerById } from "../api/projectsEngineersApi";
import type { Developer } from "../types/dashboard";
import { formatSecondsAsHhMm } from "../utils/formatDuration";

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

function parseLocalDate(iso: string): Date {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d);
}

function formatDateInput(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function activityClasses(activity: string): string {
  switch (activity) {
    case "SUSPICIOUS":
      return "bg-rose-600 text-white ring-1 ring-inset ring-white/20";
    case "NO_COMMENT":
      return "bg-amber-400 text-amber-950 ring-1 ring-inset ring-amber-900/15";
    case "LLM_ERROR":
      return "bg-slate-300 text-slate-900 ring-1 ring-inset ring-slate-400/40";
    case "LOGGED":
      return "bg-emerald-500 text-white ring-1 ring-inset ring-white/20";
    case "REMINDER_NO_LOG":
      return "bg-orange-500 text-white ring-1 ring-inset ring-white/20";
    case "MISSING":
      return "bg-red-100 text-red-800 ring-1 ring-red-200";
    default:
      return "bg-slate-100 text-slate-400 ring-1 ring-slate-200";
  }
}

function activitySymbol(cell: DeveloperActivityCell): string {
  if (cell.activity === "SUSPICIOUS") return "S";
  if (cell.activity === "NO_COMMENT") return "?";
  if (cell.activity === "LLM_ERROR") return "E";
  if (cell.activity === "LOGGED") return String(cell.totalWorklogs || 1);
  if (cell.activity === "REMINDER_NO_LOG") return "R";
  if (cell.activity === "MISSING") return "M";
  return "-";
}

function activityLabel(activity: string): string {
  if (activity === "SUSPICIOUS") return "Suspicious";
  if (activity === "NO_COMMENT") return "Poor / no comment";
  if (activity === "LLM_ERROR") return "LLM error";
  if (activity === "LOGGED") return "Logged";
  if (activity === "REMINDER_NO_LOG") return "Reminder sent, no log";
  if (activity === "MISSING") return "Missing";
  return "No data";
}

function trendLabel(trend: string): string {
  if (trend === "IMPROVING") return "Improving process adherence";
  if (trend === "DECLINING") return "Process adherence declining";
  return "Process adherence stable";
}

function trendPanelClasses(trend: string): string {
  if (trend === "IMPROVING") return "border-emerald-100 bg-emerald-50 text-emerald-950";
  if (trend === "DECLINING") return "border-rose-100 bg-rose-50 text-rose-950";
  return "border-slate-100 bg-slate-50 text-slate-900";
}

function formatDelta(value: number): string {
  if (value > 0) return `+${value}`;
  return String(value);
}

function signalLabel(signal: string): string {
  return signal
    .split("_")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function alignmentLabel(value?: string | null): string {
  if (value === "CHILD_TICKET") return "Child ticket";
  if (value === "PARENT_TICKET") return "Parent ticket";
  if (value === "BOTH") return "Child and parent";
  if (value === "UNRELATED") return "Unrelated";
  return "-";
}

export function DeveloperActivityPage() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const stateDeveloper = (location.state as { developer?: Developer } | null)?.developer ?? null;
  const [developer, setDeveloper] = useState<Developer | null>(stateDeveloper);
  const [data, setData] = useState<DeveloperActivityResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [selectedCell, setSelectedCell] = useState<DeveloperActivityCell | null>(null);
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [appliedFromDate, setAppliedFromDate] = useState("");
  const [appliedToDate, setAppliedToDate] = useState("");
  const [compare, setCompare] = useState(false);

  useEffect(() => {
    if (developer || !id) return;
    let cancelled = false;
    fetchEngineerById(id)
      .then((d) => {
        if (!cancelled) setDeveloper(d);
      })
      .catch((e) => {
        if (!cancelled) setErr(e instanceof Error ? e.message : "Failed to load developer");
      });
    return () => {
      cancelled = true;
    };
  }, [developer, id]);

  useEffect(() => {
    if (!developer) return;
    if (!developer.projectKey) {
      setErr("Developer has no project key.");
      setData(null);
      return;
    }

    let cancelled = false;
    (async () => {
      setLoading(true);
      setErr(null);
      try {
        const result = await fetchDeveloperActivity({
          developerId: developer.id,
          projectKey: developer.projectKey,
          days: 90,
          fromDate: appliedFromDate || undefined,
          toDate: appliedToDate || undefined,
          compare
        });
        if (!cancelled) {
          setData(result);
          setSelectedCell(null);
        }
      } catch (e) {
        if (!cancelled) setErr(e instanceof Error ? e.message : "Failed to load activity");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [developer, appliedFromDate, appliedToDate, compare]);

  useEffect(() => {
    if (!selectedCell) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSelectedCell(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selectedCell]);

  const grid = useMemo(() => {
    const cells = data?.cells ?? [];
    if (cells.length === 0) return { paddingStart: 0, items: [] as (DeveloperActivityCell | null)[] };
    const start = parseLocalDate(cells[0].date);
    const dow = start.getDay();
    const paddingStart = (dow + 6) % 7;
    const paddingEnd = (7 - ((paddingStart + cells.length) % 7)) % 7;
    return {
      paddingStart,
      items: [...Array(paddingStart).fill(null), ...cells, ...Array(paddingEnd).fill(null)] as (DeveloperActivityCell | null)[]
    };
  }, [data?.cells]);

  const summary = data?.summary;
  const selectedDayLabel = selectedCell
    ? parseLocalDate(selectedCell.date).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric", year: "numeric" })
    : "";
  const rangeLabel =
    data?.startDate && data?.endDate
      ? `${parseLocalDate(data.startDate).toLocaleDateString(undefined, { month: "short", day: "numeric" })} - ${parseLocalDate(data.endDate).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}`
      : "Last 90 days";
  const patternTitle = data?.dayCount ? `${data.dayCount}-day pattern` : "Activity pattern";

  const applyRange = () => {
    if (!fromDate || !toDate) {
      setErr("Select both From and To dates.");
      return;
    }
    if (fromDate > toDate) {
      setErr("From date must be before To date.");
      return;
    }
    setAppliedFromDate(fromDate);
    setAppliedToDate(toDate);
    setCompare(true);
  };

  const resetRange = () => {
    setFromDate("");
    setToDate("");
    setAppliedFromDate("");
    setAppliedToDate("");
    setCompare(false);
  };

  const quickLast30 = () => {
    const end = new Date();
    const start = new Date();
    start.setDate(end.getDate() - 29);
    setFromDate(formatDateInput(start));
    setToDate(formatDateInput(end));
  };

  return (
    <div className="space-y-4">
      <nav className="flex flex-wrap items-center gap-2 text-sm text-slate-500" aria-label="Breadcrumb">
        <Link className="font-medium text-indigo-700 hover:text-indigo-900" to="/developers">
          Developers
        </Link>
        <span>/</span>
        <span className="text-slate-700">Activity</span>
      </nav>

      <div className="flex flex-col gap-3 rounded-2xl border border-indigo-100/90 bg-white/95 px-4 py-3 shadow-sm sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-indigo-600">Developer process adherence</p>
          <h2 className="truncate text-xl font-semibold text-slate-900">{developer?.name ?? "Developer"}</h2>
          <p className="truncate text-xs text-slate-600">
            {developer?.projectKey || "No project"} {developer?.jiraAccountId ? `- ${developer.jiraAccountId}` : ""}
          </p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            <span className="rounded-md bg-slate-50 px-2 py-0.5 text-[10px] font-medium text-slate-700 ring-1 ring-indigo-100 sm:text-xs">
              {rangeLabel}
            </span>
            <span className="rounded-md bg-indigo-600/10 px-2 py-0.5 text-[10px] font-medium text-indigo-800 ring-1 ring-indigo-200/60 sm:text-xs">
              Log, quality, time, reminders, estimates
            </span>
          </div>
        </div>
        <button type="button" className="btn-secondary shrink-0" onClick={() => navigate("/developers")}>
          Back to developers
        </button>
      </div>

      <section className="surface-panel flex flex-col gap-3 p-3">
        <div className="flex flex-col gap-3 md:flex-row md:flex-wrap md:items-end">
          <label className="flex min-w-[160px] flex-col gap-1 text-sm text-slate-600">
            From
            <input
              type="date"
              className="rounded-lg border border-slate-200 px-3 py-2 text-slate-900 shadow-sm outline-none focus:border-indigo-400 focus:ring-1 focus:ring-indigo-400"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
            />
          </label>
          <label className="flex min-w-[160px] flex-col gap-1 text-sm text-slate-600">
            To
            <input
              type="date"
              className="rounded-lg border border-slate-200 px-3 py-2 text-slate-900 shadow-sm outline-none focus:border-indigo-400 focus:ring-1 focus:ring-indigo-400"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
            />
          </label>
          <label className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-700">
            <input
              type="checkbox"
              className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 disabled:opacity-50"
              checked={compare}
              disabled={!appliedFromDate || !appliedToDate}
              onChange={(e) => setCompare(e.target.checked)}
            />
            Compare with previous period
          </label>
          <button type="button" className="btn-primary" onClick={applyRange}>
            Apply
          </button>
          <button type="button" className="btn-secondary" onClick={quickLast30}>
            Last 30 days
          </button>
          <button type="button" className="btn-secondary" onClick={resetRange}>
            Reset
          </button>
        </div>
        <p className="text-xs text-slate-500">
          Use date filters to review a specific period. Comparison uses the immediately previous period of the same length.
        </p>
      </section>

      {loading && (
        <div className="flex flex-col items-center gap-2 py-12 text-slate-500">
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-indigo-200 border-t-indigo-600" />
          <p className="text-xs">Loading developer activity...</p>
        </div>
      )}
      {err && !loading && <div className="rounded-lg border border-rose-100 bg-rose-50 px-3 py-2 text-sm text-rose-800">{err}</div>}
      {!loading && !err && data && summary && (
        <div className="space-y-4">
          <section className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
            <div className={clsx("rounded-2xl border px-4 py-3 shadow-sm", trendPanelClasses(data.trend))}>
              <p className="text-[10px] font-bold uppercase tracking-wide opacity-80">Adherence score</p>
              <div className="mt-2 flex items-end gap-3">
                <span className="text-4xl font-bold leading-none">{data.adherenceScore}</span>
                <span className="pb-1 text-sm font-semibold">/ 100</span>
              </div>
              <p className="mt-2 text-sm font-semibold">{trendLabel(data.trend)}</p>
              {data.delta ? <p className="mt-1 text-xs opacity-80">{formatDelta(data.delta.adherenceScore)} vs previous period</p> : null}
            </div>
            <div className="rounded-2xl border border-slate-100 bg-white px-4 py-3 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-wide text-slate-500">Review signals</p>
                  <p className="mt-1 text-sm text-slate-700">
                    Evidence explaining why the developer is improving, declining, or stable.
                  </p>
                </div>
                {data.comparisonRange ? (
                  <span className="rounded-md bg-slate-100 px-2 py-1 text-[10px] font-semibold text-slate-600">
                    Compared with {data.comparisonRange.startDate} - {data.comparisonRange.endDate}
                  </span>
                ) : null}
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                {data.reviewSignals.length ? (
                  data.reviewSignals.map((signal) => (
                    <span key={signal} className="rounded-full bg-indigo-50 px-2.5 py-1 text-xs font-medium text-indigo-800 ring-1 ring-indigo-100">
                      {signalLabel(signal)}
                    </span>
                  ))
                ) : (
                  <span className="rounded-full bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-600 ring-1 ring-slate-100">
                    No major movement detected
                  </span>
                )}
              </div>
            </div>
          </section>

          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            <SummaryCard label="Logged days" value={summary.loggedDays} />
            <SummaryCard label="Missing days" value={summary.missingDays} />
            <SummaryCard label="Total time" value={formatSecondsAsHhMm(summary.totalTimeSpentSeconds)} />
            <SummaryCard label="Estimate coverage" value={`${summary.estimateCoveragePercent}%`} />
            <SummaryCard label="Worklogs" value={summary.totalWorklogs} />
            <SummaryCard label="Suspicious" value={summary.suspiciousCount} />
            <SummaryCard label="No comment" value={summary.noCommentCount} />
            <SummaryCard label="Valid" value={summary.validCount} />
          </div>

          {data.delta ? (
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
              <DeltaCard label="Logged days" value={data.delta.loggedDays} goodWhen="up" />
              <DeltaCard label="Missing days" value={data.delta.missingDays} goodWhen="down" />
              <DeltaCard label="Suspicious logs" value={data.delta.suspiciousCount} goodWhen="down" />
              <DeltaCard label="Estimate coverage" value={data.delta.estimateCoveragePercent} goodWhen="up" suffix="%" />
            </div>
          ) : null}

          <section className="surface-panel p-3">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wide text-indigo-700">{patternTitle}</h3>
                <p className="mt-0.5 text-[11px] text-slate-600">
                  Cell color shows the strongest signal for that day; click a cell to inspect worklog reasons.
                </p>
              </div>
              <span className="text-[10px] text-slate-500">{data.dayCount} days</span>
            </div>
            <div className="grid grid-cols-7 gap-1 sm:gap-1.5">
              {WEEKDAYS.map((d) => (
                <div key={d} className="pb-0.5 text-center text-[9px] font-semibold uppercase tracking-wide text-slate-400 sm:text-[10px]">
                  {d}
                </div>
              ))}
              {grid.items.map((cell, idx) => {
                if (!cell) return <div key={`e-${idx}`} className="aspect-square min-h-[2.25rem] sm:min-h-[2.75rem]" />;

                const dt = parseLocalDate(cell.date);
                let prev: DeveloperActivityCell | null = null;
                for (let j = idx - 1; j >= 0; j--) {
                  const c = grid.items[j];
                  if (c) {
                    prev = c;
                    break;
                  }
                }
                const monthBanner =
                  !prev || parseLocalDate(prev.date).getMonth() !== dt.getMonth() || parseLocalDate(prev.date).getFullYear() !== dt.getFullYear();
                const estimateText =
                  cell.withEstimateWorklogs + cell.missingEstimateWorklogs > 0
                    ? `Estimate ${cell.estimateCoveragePercent}% (${cell.withEstimateWorklogs}/${cell.withEstimateWorklogs + cell.missingEstimateWorklogs})`
                    : "No estimate data";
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
                      title={`${cell.date} - ${activityLabel(cell.activity)} - ${formatSecondsAsHhMm(cell.totalTimeSpentSeconds)} - ${estimateText}`}
                      onClick={() => setSelectedCell(cell)}
                      className={clsx(
                        "flex aspect-square min-h-[2.25rem] flex-col items-center justify-center rounded-md text-[10px] font-semibold transition hover:z-10 hover:brightness-105 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 sm:min-h-[2.75rem] sm:text-[11px]",
                        activityClasses(cell.activity),
                        selectedCell?.date === cell.date && "outline outline-2 outline-offset-2 outline-indigo-500"
                      )}
                    >
                      <span>{dt.getDate()}</span>
                      <span className="mt-0.5 text-[8px] font-normal opacity-90 sm:text-[9px]">{activitySymbol(cell)}</span>
                    </button>
                  </Fragment>
                );
              })}
            </div>
            <div className="mt-2 flex flex-wrap gap-2 rounded-lg border border-slate-100 bg-white px-2 py-2 text-[10px] text-slate-600 sm:text-xs">
              <LegendDot className="bg-emerald-500" label="Logged / valid" />
              <LegendDot className="bg-rose-600" label="Suspicious" />
              <LegendDot className="bg-amber-400" label="Poor / no comment" />
              <LegendDot className="bg-orange-500" label="Reminder no log" />
              <LegendDot className="bg-red-100 ring-1 ring-red-200" label="Missing" />
              <LegendDot className="bg-slate-100 ring-1 ring-slate-200" label="No data" />
            </div>
          </section>

        </div>
      )}
      <DayDetailDialog cell={selectedCell} dayLabel={selectedDayLabel} onClose={() => setSelectedCell(null)} />
    </div>
  );
}

function SummaryCard({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="rounded-xl border border-slate-100 bg-slate-50/70 px-3 py-2">
      <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">{label}</p>
      <p className="mt-1 text-base font-semibold text-slate-900">{value}</p>
    </div>
  );
}

function DayDetailDialog({ cell, dayLabel, onClose }: { cell: DeveloperActivityCell | null; dayLabel: string; onClose: () => void }) {
  if (!cell) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4">
      <button type="button" className="absolute inset-0 bg-slate-900/45 backdrop-blur-[2px]" aria-label="Close day details" onClick={onClose} />
      <div
        role="dialog"
        aria-modal="true"
        className="relative max-h-[92vh] w-full max-w-3xl overflow-hidden rounded-xl border border-indigo-100/90 bg-white shadow-2xl"
      >
        <div className="border-b border-indigo-100/80 bg-gradient-to-r from-indigo-50/90 to-white px-4 py-3 sm:px-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-wider text-indigo-600">Review evidence</p>
              <h3 className="text-base font-semibold text-slate-900">{dayLabel}</h3>
              <p className="mt-0.5 text-xs text-slate-600">{dayLeadExplanation(cell)}</p>
            </div>
            <button type="button" className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-sm text-slate-600 hover:bg-slate-50" onClick={onClose}>
              Close
            </button>
          </div>
        </div>
        <div className="max-h-[calc(92vh-6rem)] space-y-3 overflow-y-auto px-4 py-3 sm:px-5 sm:py-4">
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            <SummaryCard label="Worklogs" value={cell.totalWorklogs} />
            <SummaryCard label="Time" value={formatSecondsAsHhMm(cell.totalTimeSpentSeconds)} />
            <SummaryCard label="Estimate coverage" value={`${cell.estimateCoveragePercent}%`} />
            <SummaryCard label="Reminder" value={cell.reminderEmailStatus} />
          </div>

          {cell.worklogs.length ? (
            <div className="space-y-2">
              {cell.worklogs.map((log) => (
                <div key={`${log.id}-${log.worklogId}`} className="rounded-lg border border-slate-100 bg-white px-3 py-2">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-mono text-[11px] font-semibold text-slate-600">{log.issueKey || "No issue"}</p>
                      <p className="mt-0.5 truncate text-sm font-semibold text-slate-900" title={log.summary}>
                        {log.summary || "Untitled issue"}
                      </p>
                    </div>
                    <span className={clsx("rounded-md px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide", classificationPillClasses(log.classification))}>
                      {classificationLabel(log.classification)}
                    </span>
                  </div>
                  <div className="mt-2 grid gap-2 text-xs text-slate-700 sm:grid-cols-2">
                    <DetailLine label="Started" value={log.started || "-"} />
                    <DetailLine label="Time spent" value={formatSecondsAsHhMm(log.timeSpentSeconds)} />
                    <DetailLine label="Original estimate" value={log.hasOriginalEstimate ? formatSecondsAsHhMm(log.originalEstimateSeconds) : "Missing"} />
                    <DetailLine label="Flags" value={log.flags.length ? log.flags.join(", ") : "-"} />
                    <DetailLine label="LLM quality" value={log.llmQualityScore == null ? "-" : `${log.llmQualityScore}/100`} />
                    <DetailLine label="LLM confidence" value={log.llmConfidence == null ? "-" : `${log.llmConfidence}/100`} />
                    <DetailLine label="Alignment" value={alignmentLabel(log.llmAlignment)} />
                    <DetailLine label="Review signals" value={log.llmSignals?.length ? log.llmSignals.join(", ") : "-"} />
                  </div>
                  <div className="mt-2 rounded-lg bg-amber-50 px-3 py-2">
                    <p className="text-[10px] font-bold uppercase tracking-wide text-amber-900">Why marked this way</p>
                    <p className="mt-1 whitespace-pre-wrap text-xs leading-relaxed text-amber-950">{log.reason?.trim() || "No audit reason saved."}</p>
                  </div>
                  <div className="mt-2 rounded-lg bg-slate-50 px-3 py-2">
                    <p className="text-[10px] font-bold uppercase tracking-wide text-slate-500">Worklog comment</p>
                    <p className="mt-1 whitespace-pre-wrap text-xs leading-relaxed text-slate-700">{log.commentText?.trim() || "No comment."}</p>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="rounded-lg border border-slate-100 bg-slate-50 px-3 py-2 text-sm text-slate-600">
              {cell.activity === "REMINDER_NO_LOG"
                ? "No worklog was found for this day, and a missing-log reminder was sent."
                : cell.activity === "MISSING"
                  ? "No worklog was found for this day."
                  : "No audited worklogs are available for this day."}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function DeltaCard({ label, value, goodWhen, suffix = "" }: { label: string; value: number; goodWhen: "up" | "down"; suffix?: string }) {
  const isGood = value === 0 ? null : goodWhen === "up" ? value > 0 : value < 0;
  return (
    <div className="rounded-xl border border-slate-100 bg-white px-3 py-2">
      <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">{label}</p>
      <p
        className={clsx(
          "mt-1 text-base font-semibold",
          isGood === true && "text-emerald-700",
          isGood === false && "text-rose-700",
          isGood == null && "text-slate-700"
        )}
      >
        {formatDelta(value)}
        {suffix}
      </p>
    </div>
  );
}

function dayLeadExplanation(cell: DeveloperActivityCell): string {
  if (cell.activity === "SUSPICIOUS") return "This day is marked suspicious because at least one worklog failed the process-quality checks.";
  if (cell.activity === "NO_COMMENT") return "This day is marked poor/no-comment because one or more worklogs lacked enough detail.";
  if (cell.activity === "LLM_ERROR") return "This day needs review because automated quality classification hit an error.";
  if (cell.activity === "REMINDER_NO_LOG") return "This day shows reminder dependency: no worklog was found and a reminder was sent.";
  if (cell.activity === "MISSING") return "This day is marked missing because no worklog was found.";
  if (cell.activity === "LOGGED") return "This day follows the expected process based on the currently tracked checks.";
  return "No tracked process evidence is available for this day.";
}

function classificationLabel(classification: string): string {
  if (classification === "VALID") return "Valid";
  if (classification === "SUSPICIOUS") return "Suspicious";
  if (classification === "NO_COMMENT") return "No comment";
  if (classification === "LLM_ERROR") return "LLM error";
  return classification || "Unknown";
}

function classificationPillClasses(classification: string): string {
  if (classification === "VALID") return "bg-emerald-100 text-emerald-800";
  if (classification === "SUSPICIOUS") return "bg-rose-100 text-rose-800";
  if (classification === "NO_COMMENT") return "bg-amber-100 text-amber-900";
  return "bg-slate-100 text-slate-700";
}

function DetailLine({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">{label}</p>
      <p className="mt-0.5 break-words text-slate-800">{value}</p>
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
