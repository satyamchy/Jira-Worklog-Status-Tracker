import clsx from "clsx";
import { useEffect, useMemo, useState } from "react";
import { X } from "lucide-react";
import type { MissingLogActivityCell, MissingLogActivityResponse } from "../api/notificationsApi";
import { fetchDeveloperMissingActivity } from "../api/notificationsApi";

type Props = {
  open: boolean;
  onClose: () => void;
  developerId: string | null;
  projectKey: string;
  userName: string;
  email: string;
};

function parseLocalDate(iso: string): Date {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d);
}

function activityPillClasses(a: MissingLogActivityCell["activity"]): string {
  switch (a) {
    case "LOGGED":
      return "bg-emerald-600 text-white ring-1 ring-emerald-700/30";
    case "REMINDER_NO_LOG":
      return "bg-amber-400 text-amber-950 ring-1 ring-amber-600/20";
    case "MISSING":
      return "bg-rose-600 text-white ring-1 ring-rose-800/25";
    default:
      return "bg-slate-100 text-slate-500 ring-1 ring-slate-200";
  }
}

function activityLabel(a: MissingLogActivityCell["activity"]): string {
  switch (a) {
    case "LOGGED":
      return "Logged";
    case "REMINDER_NO_LOG":
      return "Reminder, no log";
    case "MISSING":
      return "Missing";
    default:
      return "No data";
  }
}

const WEEKDAY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function isWeekend(d: Date): boolean {
  const day = d.getDay();
  return day === 0 || day === 6;
}

export function UserMissingActivityModal({ open, onClose, developerId, projectKey, userName, email }: Props) {
  const [data, setData] = useState<MissingLogActivityResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !developerId) {
      setData(null);
      setErr(null);
      return;
    }
    let cancelled = false;
    (async () => {
      setLoading(true);
      setErr(null);
      try {
        const d = await fetchDeveloperMissingActivity({ developerId, projectKey, days: 30 });
        if (!cancelled) setData(d);
      } catch (e) {
        if (!cancelled) setErr(e instanceof Error ? e.message : "Failed to load activity");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, developerId, projectKey]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const sortedDaysDesc = useMemo(() => {
    const cells = data?.cells ?? [];
    return [...cells].sort((a, b) => b.date.localeCompare(a.date));
  }, [data]);

  if (!open) return null;

  const rangeLabel =
    data?.startDate && data?.endDate
      ? `${parseLocalDate(data.startDate).toLocaleDateString(undefined, { month: "short", day: "numeric" })} → ${parseLocalDate(data.endDate).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}`
      : "Last 30 days";

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4">
      <button
        type="button"
        className="absolute inset-0 bg-slate-900/45 backdrop-blur-[2px] transition-opacity"
        aria-label="Close dialog"
        onClick={onClose}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="activity-modal-title"
        className="relative max-h-[90vh] w-full max-w-lg overflow-hidden rounded-xl border border-indigo-100/90 bg-white shadow-2xl shadow-indigo-950/15"
      >
        <div className="border-b border-indigo-100/80 bg-gradient-to-r from-indigo-50/90 to-white px-4 py-3 sm:px-5">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-indigo-600">Activity</p>
              <h2 id="activity-modal-title" className="truncate text-base font-semibold text-slate-900 sm:text-lg">
                {userName}
              </h2>
              <p className="truncate text-xs text-slate-600 sm:text-sm">{email || "—"}</p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                <span className="inline-flex items-center rounded-md bg-white px-2 py-0.5 text-[10px] font-medium text-slate-700 ring-1 ring-indigo-100 sm:text-xs">
                  {projectKey}
                </span>
                <span className="inline-flex items-center rounded-md bg-indigo-600/10 px-2 py-0.5 text-[10px] font-medium text-indigo-800 ring-1 ring-indigo-200/60 sm:text-xs">
                  {rangeLabel}
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="shrink-0 rounded-lg border border-slate-200 bg-white p-1.5 text-slate-500 transition hover:bg-slate-50 hover:text-slate-800"
              aria-label="Close"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="max-h-[calc(90vh-7rem)] overflow-y-auto px-3 py-3 sm:px-4 sm:py-4">
          {loading && (
            <div className="flex flex-col items-center justify-center gap-2 py-10 text-slate-500">
              <div className="h-7 w-7 animate-spin rounded-full border-2 border-indigo-200 border-t-indigo-600" />
              <p className="text-xs">Loading…</p>
            </div>
          )}
          {err && !loading && <div className="rounded-lg border border-rose-100 bg-rose-50 px-3 py-2 text-xs text-rose-800">{err}</div>}
          {!loading && !err && data && (
            <>
              <p className="mb-2 text-[11px] leading-snug text-slate-600 sm:text-xs">
                Newest first. Weekends are tinted. Yellow = reminder sent without log yet.
              </p>

              <ul className="space-y-1">
                {sortedDaysDesc.map((cell) => {
                  const dt = parseLocalDate(cell.date);
                  const weekend = isWeekend(dt);
                  const label = activityLabel(cell.activity);
                  const title = `${cell.date} — ${label}`;

                  return (
                    <li
                      key={cell.date}
                      title={title}
                      className={clsx(
                        "flex items-center justify-between gap-2 rounded-lg border px-2 py-1.5 text-xs sm:text-sm",
                        weekend ? "border-violet-200/80 bg-violet-50/90" : "border-slate-100 bg-slate-50/40"
                      )}
                    >
                      <div className="min-w-0 shrink">
                        <span className="font-mono font-semibold text-slate-800">{cell.date}</span>
                        <span className={clsx("ml-1.5 text-[10px] font-medium sm:text-xs", weekend ? "text-violet-700" : "text-slate-500")}>
                          {WEEKDAY_SHORT[dt.getDay()]}
                          {weekend ? " · weekend" : ""}
                        </span>
                      </div>
                      <span
                        className={clsx(
                          "shrink-0 rounded-md px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide sm:text-[11px]",
                          activityPillClasses(cell.activity)
                        )}
                      >
                        {label}
                      </span>
                    </li>
                  );
                })}
              </ul>

              <div className="mt-3 flex flex-wrap gap-x-3 gap-y-1.5 rounded-lg border border-slate-100 bg-white px-2.5 py-2">
                <LegendItem color="bg-emerald-600" label="Worklog" />
                <LegendItem color="bg-rose-600" label="Missing" />
                <LegendItem color="bg-amber-400" label="Reminder" />
                <LegendItem color="bg-slate-100 ring-1 ring-slate-200" label="No batch" />
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function LegendItem({ color, label }: { color: string; label: string }) {
  return (
    <div className="flex items-center gap-1.5 text-[10px] text-slate-600 sm:text-xs">
      <span className={`h-2.5 w-2.5 shrink-0 rounded-sm ${color}`} />
      <span>{label}</span>
    </div>
  );
}
