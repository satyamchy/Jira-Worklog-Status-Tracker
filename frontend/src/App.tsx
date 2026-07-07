import { Navigate, Route, Routes } from "react-router-dom";
import { RequireAuth } from "./components/RequireAuth";
import { AppLayout } from "./layouts/AppLayout";
import { LoginPage } from "./pages/LoginPage";
import { DashboardPage } from "./pages/DashboardPage";
import { DeveloperActivityPage } from "./pages/DeveloperActivityPage";
import { DevelopersPage } from "./pages/DevelopersPage";
import { MissingLogsPage } from "./pages/MissingLogsPage";
import { ProjectsPage } from "./pages/ProjectsPage";
import { SuspiciousLogsPage } from "./pages/SuspiciousLogsPage";

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route
        path="/*"
        element={
          <RequireAuth>
            <AppLayout>
              <Routes>
                <Route path="/" element={<DashboardPage />} />
                <Route path="/projects" element={<ProjectsPage />} />
                <Route path="/developers" element={<DevelopersPage />} />
                <Route path="/developers/:id/activity" element={<DeveloperActivityPage />} />
                <Route path="/engineers" element={<Navigate to="/developers" replace />} />
                <Route path="/suspicious" element={<SuspiciousLogsPage />} />
                <Route path="/missing" element={<MissingLogsPage />} />
                
                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
            </AppLayout>
          </RequireAuth>
        }
      />
    </Routes>
  );
}
