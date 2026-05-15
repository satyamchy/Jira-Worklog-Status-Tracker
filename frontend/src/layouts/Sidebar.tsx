import { ClipboardList, FolderKanban, LayoutDashboard, ShieldAlert, Users } from "lucide-react";
import { NavLink } from "react-router-dom";

const menu = [
  { to: "/", label: "Dashboard", icon: LayoutDashboard },
  { to: "/projects", label: "Projects", icon: FolderKanban },
  { to: "/developers", label: "Developers", icon: Users },
  { to: "/missing", label: "Missing Logs", icon: ClipboardList },
  // { to: "/suspicious", label: "Suspicious Logs", icon: ShieldAlert }
];

export function Sidebar() {
  return (
    <aside className="hidden w-72 border-r border-indigo-100/80 bg-white/95 p-4 shadow-sm backdrop-blur-sm md:block">
      <h1 className="mb-4 bg-gradient-to-r from-indigo-800 to-violet-700 bg-clip-text text-lg font-bold text-transparent">
        Jira Worklog Tracker
      </h1>
      <nav className="space-y-1">
        {menu.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            className={({ isActive }) =>
              `flex items-center gap-3 rounded-xl px-3 py-2 text-sm transition ${
                isActive
                  ? "bg-indigo-600 font-semibold text-white shadow-md shadow-indigo-900/15"
                  : "text-slate-600 hover:bg-indigo-50/80 hover:text-indigo-900"
              }`
            }
          >
            <item.icon className="h-4 w-4 shrink-0" />
            <span>{item.label}</span>
          </NavLink>
        ))}
      </nav>
    </aside>
  );
}
