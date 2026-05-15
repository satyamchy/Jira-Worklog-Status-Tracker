import { app } from "./app.js";
import { env } from "./config/env.js";
// import { startScheduler } from "./scheduler.js";
import { logDatabaseStatus } from "./services/db.js";
app.listen(env.PORT, () => {
    console.log(`Backend running on port ${env.PORT}`);
    void logDatabaseStatus();
});
// startScheduler();
