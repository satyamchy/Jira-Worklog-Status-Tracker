import type { LucideIcon } from "lucide-react";
import { TrendingUp } from "lucide-react";

export function StatCard({
  title,
  value,
  trend,
  hint,
  icon: Icon
}: {
  title: string;
  value: string | number;
  /** Optional; omit for database-driven cards without a trend line. */
  trend?: string;
  /** Short context under the value (e.g. what this metric counts). */
  hint?: string;
  icon?: LucideIcon;
}) {
  return (
    <div className="rounded-2xl border border-indigo-100/80 bg-gradient-to-br from-white via-white to-indigo-50/25 p-4 shadow-sm transition hover:-translate-y-0.5 hover:border-indigo-200 hover:shadow-md">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <p className="text-xs font-medium uppercase tracking-wide text-indigo-600/90">{title}</p>
          <p className="mt-1.5 text-2xl font-semibold tracking-tight text-slate-900">{value}</p>
          {hint != null && hint !== "" && <p className="mt-1.5 text-[11px] leading-snug text-slate-500">{hint}</p>}
        </div>
        {Icon != null && (
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-indigo-600/10 text-indigo-600 ring-1 ring-indigo-100">
            <Icon className="h-4 w-4" aria-hidden />
          </span>
        )}
      </div>
      {trend != null && trend !== "" && (
        <div className="mt-3 flex items-center gap-2 text-xs text-emerald-600">
          <TrendingUp className="h-4 w-4 shrink-0" />
          <span>{trend}</span>
        </div>
      )}
    </div>
  );
}
