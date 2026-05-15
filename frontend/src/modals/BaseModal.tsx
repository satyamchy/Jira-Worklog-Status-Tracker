import { ReactNode } from "react";

export function BaseModal({ open, title, children }: { open: boolean; title: string; children: ReactNode }) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 grid place-items-center bg-black/20 p-4">
      <div className="w-full max-w-xl rounded-2xl bg-white p-5 shadow-soft">
        <h3 className="text-lg font-semibold">{title}</h3>
        <div className="mt-3">{children}</div>
      </div>
    </div>
  );
}
