import { ReactNode } from "react";
import { Sidebar } from "./Sidebar";
import { Topbar } from "./Topbar";

export function AppLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-screen">
      <Sidebar />
      <div className="flex flex-1 flex-col p-4 md:p-6">
        <Topbar />
        <main className="mt-1 flex-1">{children}</main>
      </div>
    </div>
  );
}
