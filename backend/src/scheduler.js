// import cron from "node-cron";
// import { env } from "./config/env.js";
// import { runDailyBatch } from "./services/batch-runner.service.js";
// export function startScheduler() {
//     cron.schedule(env.DAILY_BATCH_CRON, async () => {
//         try {
//             let projectName = env.JIRA_PROJECT_KEYS ? env.JIRA_PROJECT_KEYS.split(",")[0].trim() : "LOTUS";
//             const result = await runDailyBatch(projectName);
//             console.log(`[scheduler] Daily batch success users=${result.processedUsers} noLogs=${result.usersWithNoLogs} suspicious=${result.suspiciousUsers} good=${result.goodUsers} llmUsed=${result.llmUsedCount}`);
//         }
//         catch (error) {
//             const message = error instanceof Error ? error.message : "Unknown scheduler error";
//             console.error(`[scheduler] Daily batch failed: ${message}`);
//         }
//     });
// }
