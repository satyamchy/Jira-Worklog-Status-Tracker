import { Navigate, useLocation } from "react-router-dom";
import { authService } from "../services/authService";

export function RequireAuth({ children }: { children: React.ReactNode }) {
  const location = useLocation();
  const token = authService.getToken();

  if (!token) {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  }

  return <>{children}</>;
}

