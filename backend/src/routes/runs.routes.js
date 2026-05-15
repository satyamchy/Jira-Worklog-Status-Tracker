import { Router } from "express";
import { z } from "zod";
import { asyncHandler } from "../middleware/async-handler.js";
import { authenticate, authorize } from "../middleware/auth.js";
import { runDailyBatch } from "../services/batch-runner.service.js";
import { db } from "../services/db.js";


const router = Router();
const runSchema = z.object({
    projectName: z.string().optional()
});


router.post("/sync-project", authenticate, authorize(["admin"]), asyncHandler(async (req, res) => {
    const projectKeyRaw = typeof req.body?.projectKey === "string" ? req.body.projectKey : "";
    const projectKey = projectKeyRaw.trim().toUpperCase();
    if (!projectKey) {
        res.status(400).json({ message: "projectKey is required" });
        return;
    }
    const state = await db.query(
        `SELECT last_successful_sync_at, jira_base_url, jira_email, jira_api_token FROM projects WHERE project_key = $1`,
        [projectKey]
    );
    if (!state.rows[0]) {
        res.status(404).json({ message: "Project not found", projectKey });
        return;
    }
    const row = state.rows[0];
    if (!row.jira_base_url?.trim() || !row.jira_email?.trim() || !row.jira_api_token?.trim()) {
        res.status(400).json({ message: "Project is missing Jira URL, email, or API token. Edit the project and save credentials.", projectKey });
        return;
    }
    const last = row.last_successful_sync_at;
    const sinceIso = last ? new Date(last).toISOString() : null;

    try {
        const result = await runDailyBatch(projectKey, { sinceIso: sinceIso ?? undefined });
        const now = new Date();
        await db.query(
            `
            UPDATE projects
            SET last_successful_sync_at = $2, updated_at = CURRENT_TIMESTAMP
            WHERE project_key = $1
          `,
            [projectKey, now.toISOString()]
        );
        res.json({
            projectKey,
            sinceIso,
            lastSuccessfulSyncAt: now.toISOString(),
            result
        });
    }
    catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        res.status(500).json({ message: "Sync failed", error: msg, projectKey, sinceIso });
    }
}));
export default router;
