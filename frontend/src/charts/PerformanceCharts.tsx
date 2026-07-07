import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis
} from "recharts";
import type { DashboardChartsPayload } from "../api/dashboardApi";

const EMPTY_WEEKLY = [{ day: "—", count: 0 }];
const EMPTY_PIE = [
  { name: "Suspicious", value: 0, fill: "#fecaca" },
  { name: "LLM error", value: 0, fill: "#cbd5e1" },
  { name: "Genuine", value: 0, fill: "#bbf7d0" }
];
const EMPTY_BAR = [{ project: "—", value: 0 }];

const EMPTY_CHARTS: DashboardChartsPayload = {
  weeklyLoggedByDay: [],
  suspiciousVsGenuine: [],
  projectActiveDevelopers: [],
  logConsistencyByDay: []
};

type Props = {
  charts?: DashboardChartsPayload;
};

export function PerformanceCharts({ charts = EMPTY_CHARTS }: Props) {
  const weekly = charts.weeklyLoggedByDay.length ? charts.weeklyLoggedByDay : EMPTY_WEEKLY;
  const pieRaw = charts.suspiciousVsGenuine.filter((s) => s.value > 0);
  const pie = pieRaw.length ? pieRaw : EMPTY_PIE;
  const bars = charts.projectActiveDevelopers.length ? charts.projectActiveDevelopers : EMPTY_BAR;
  const consistency = charts.logConsistencyByDay.length ? charts.logConsistencyByDay : [{ day: "—", score: 0 }];
  const showBarLabels = bars.length > 0 && bars.length <= 14 && bars[0].project !== "—";

  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
      <ChartCard
        title="Worklogs logged"
        subtitle="Count of developers who logged at least one worklog per day (last 7 days). Helps spot mid-week dips or end-of-week spikes."
      >
        <ResponsiveContainer width="100%" height={260}>
          <LineChart data={weekly} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
            <XAxis dataKey="day" tick={{ fontSize: 11 }} />
            <YAxis allowDecimals={false} tick={{ fontSize: 11 }} label={{ value: "People", angle: -90, position: "insideLeft", style: { fontSize: 10, fill: "#64748b" } }} />
            <Tooltip contentStyle={{ borderRadius: 12, border: "1px solid #e2e8f0" }} formatter={(v: number) => [`${v}`, "Logged"]} />
            <Line type="monotone" dataKey="count" name="Logged" stroke="#4f46e5" strokeWidth={2} dot={{ r: 4, fill: "#4f46e5" }} activeDot={{ r: 6 }} />
          </LineChart>
        </ResponsiveContainer>
      </ChartCard>

      <ChartCard
        title="Worklog audits"
        subtitle="Share of audited worklogs classified as suspicious, LLM error, or genuine (last 30 days). LLM errors mean the review failed, not that the worklog is suspicious."
      >
        <ResponsiveContainer width="100%" height={260}>
          <PieChart>
            <Tooltip contentStyle={{ borderRadius: 12 }} formatter={(v: number, name: string) => [`${v}`, name]} />
            <Legend verticalAlign="middle" align="right" layout="vertical" wrapperStyle={{ fontSize: 12 }} />
            <Pie data={pie} dataKey="value" nameKey="name" cx="42%" cy="50%" outerRadius={88} stroke="#fff" strokeWidth={1} label={({ name, percent }) => `${name} ${((percent ?? 0) * 100).toFixed(0)}%`}>
              {pie.map((entry, i) => (
                <Cell key={`cell-${entry.name}-${i}`} fill={entry.fill} />
              ))}
            </Pie>
          </PieChart>
        </ResponsiveContainer>
      </ChartCard>

      <ChartCard
        title="Active developers by project"
        subtitle="Headcount considered active for each Jira project key. Compare bar heights when prioritising support or sync frequency."
      >
        <ResponsiveContainer width="100%" height={280}>
          <BarChart data={bars} margin={{ top: 28, right: 8, left: 0, bottom: 4 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
            <XAxis dataKey="project" tick={{ fontSize: 10 }} interval={0} angle={-22} textAnchor="end" height={72} />
            <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
            <Tooltip contentStyle={{ borderRadius: 12 }} formatter={(v: number) => [`${v}`, "Active"]} />
            <Bar dataKey="value" name="Active" fill="#6366f1" radius={[6, 6, 0, 0]}>
              {showBarLabels ? <LabelList dataKey="value" position="top" style={{ fontSize: 11, fill: "#475569" }} /> : null}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </ChartCard>

      <ChartCard
        title="Log consistency"
        subtitle="Percentage of active roster that logged each day (7 days). The 80% line is a simple visual target, not a business rule."
      >
        <ResponsiveContainer width="100%" height={260}>
          <AreaChart data={consistency} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
            <XAxis dataKey="day" tick={{ fontSize: 11 }} />
            <YAxis domain={[0, 100]} tick={{ fontSize: 11 }} unit="%" />
            <Tooltip contentStyle={{ borderRadius: 12 }} formatter={(v: number) => [`${v}%`, "Roster logged"]} />
            <ReferenceLine y={80} stroke="#94a3b8" strokeDasharray="4 4" label={{ value: "80%", position: "right", fill: "#64748b", fontSize: 11 }} />
            <Area type="monotone" dataKey="score" name="%" stroke="#0ea5e9" fill="#bae6fd" strokeWidth={2} />
          </AreaChart>
        </ResponsiveContainer>
      </ChartCard>
    </div>
  );
}

function ChartCard({ title, subtitle, children }: { title: string; subtitle: string; children: React.ReactNode }) {
  return (
    <div className="rounded-2xl border border-indigo-100/80 bg-white p-4 shadow-sm">
      <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
      <p className="mb-3 mt-1 text-xs leading-relaxed text-slate-500">{subtitle}</p>
      {children}
    </div>
  );
}
