export function LoadingSkeleton() {
  return (
    <div className="animate-pulse rounded-2xl bg-white p-4 shadow-soft border border-slate-100">
      <div className="h-4 w-32 rounded bg-slate-200" />
      <div className="mt-3 h-8 w-20 rounded bg-slate-200" />
      <div className="mt-3 h-3 w-40 rounded bg-slate-200" />
    </div>
  );
}
