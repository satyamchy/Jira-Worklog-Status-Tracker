import { Router } from "express";
import { asyncHandler } from "../middleware/async-handler.js";
import { authenticate, authorize } from "../middleware/auth.js";
import { runDailyBatch } from "../services/batch-runner.service.js";
import { fetchProjectWorklogsLast1d , fetchProjectIssuesLast1d, fetchAllProjects, checkProjectExists} from "../services/jira.service.js";
const router = Router();

router.get("/logs", asyncHandler(async (req, res) => {
    const projectKey = typeof req.query.projectKey === "string" ? req.query.projectKey : "SHFLR";
    if (!projectKey) {
        res.status(400).json({ message: "projectKey query param is required" });
        return;
    }
    console.log("Fetching worklogs for projectKey:", projectKey);

    const result = await runDailyBatch(projectKey);
    // checkpoint: log the result of the batch run
    console.log("Jira sync completed through daily pipeline", result);
    res.json({
        message: "Jira sync completed through daily pipeline",
         ...result
    });
}));


// router.get("/todayissues", asyncHandler(async (req, res) => {
//     const projectKey =  "SHFLR";

//     //const result = await fetchProjectIssuesLast1d(projectKey);
//     const result = await fetchProjectWorklogsLast1d(projectKey);

//     //console.log("result, ", result);
//     console.log(result.length);
//     res.json({
//         success: true,
//         total: result.length,
//         issues: result
//     });
// }));


// router.get("/checkproject", asyncHandler(async (req, res) => {
//     const projectKey = typeof req.query.projectKey === "string" ? req.query.projectKey : "";
//     if (!projectKey.trim()) {
//         res.status(400).json({ success: false, exists: false, message: "projectKey query param is required" });
//         return;
//     }
//     const result = await checkProjectExists(projectKey);
//     res.json(result);
// }));

// router.get("/allprojects", asyncHandler(async (req, res) => {
//     const result = await fetchAllProjects();
//     res.json({
//         success: true,
//         total: result.total,
//         projects: result.projects
//     });
    
// }));

export default router;
