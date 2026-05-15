import { Router } from "express";
import { authenticate, authorize, ROLES_ALL } from "../middleware/auth.js";
import { asyncHandler } from "../middleware/async-handler.js";
import { getDashboardMetrics } from "../services/dashboard-metrics.service.js";
import { getDashboardEngineerStatus } from "../services/dashboard-status.service.js";

const router = Router();

/** Aggregated KPIs + chart series; optional `projectKey` filters to one project. */
router.get("/metrics", authenticate, authorize(ROLES_ALL), asyncHandler(async (req, res) => {
  const projectKey = typeof req.query.projectKey === "string" ? req.query.projectKey : "";
  const payload = await getDashboardMetrics(projectKey);
  res.json(payload);
}));

/**
 * Unified engineer status for a project + date (merge developers + worklog_audits + developer_logs_status).
 * Query: project | projectKey (Jira key), date (YYYY-MM-DD), q (optional search).
 */
router.get("/status", authenticate, authorize(ROLES_ALL), asyncHandler(async (req, res) => {
  const projectRaw =
    typeof req.query.project === "string"
      ? req.query.project
      : typeof req.query.projectKey === "string"
        ? req.query.projectKey
        : "";
  const dateRaw = typeof req.query.date === "string" ? req.query.date : "";
  const q = typeof req.query.q === "string" ? req.query.q : "";

  const payload = await getDashboardEngineerStatus(projectRaw, dateRaw, q);
  res.json(payload);
}));

export default router;
