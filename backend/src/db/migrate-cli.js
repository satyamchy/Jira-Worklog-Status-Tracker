/**
 * Applies schema, backfills, and indexes (formerly run on every server start).
 * Run after deploy or when setting up a fresh database:
 *   npm run db:migrate
 */
import "../config/env.js";
import { applySchema } from "./schema/bootstrap.js";
import { db } from "./connection.js";

async function main() {
  console.log("[db:migrate] applying schema…");
  await applySchema();
  console.log("[db:migrate] finished OK");
  await db.end();
  process.exit(0);
}

main().catch(async (err) => {
  console.error("[db:migrate] failed:", err);
  try {
    await db.end();
  } catch {
    /* ignore */
  }
  process.exit(1);
});
