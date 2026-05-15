import { LogOut } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { authService } from "../services/authService";

export function Topbar() {
  const navigate = useNavigate();
  return (
    <header className="mb-4 flex justify-end rounded-2xl border border-indigo-100/90 bg-white/95 px-3 py-2 shadow-sm backdrop-blur-sm">
      <button
        type="button"
        className="btn-primary"
        onClick={() => {
          authService.clearSession();
          navigate("/login", { replace: true });
        }}
      >
        <LogOut className="h-4 w-4" />
        Logout
      </button>
    </header>
  );
}
