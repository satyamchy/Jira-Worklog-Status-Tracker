import clsx from "clsx";

export function Badge({ label, tone = "gray" }: { label: string; tone?: "green" | "yellow" | "red" | "gray" | "blue" }) {
  const style = {
    green: "bg-emerald-100 text-emerald-700",
    yellow: "bg-amber-100 text-amber-700",
    red: "bg-rose-100 text-rose-700",
    blue: "bg-blue-100 text-blue-700",
    gray: "bg-slate-100 text-slate-700"
  }[tone];

  return <span className={clsx("rounded-full px-2 py-1 text-xs font-semibold", style)}>{label}</span>;
}
