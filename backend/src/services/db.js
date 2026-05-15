/**
 * Database entrypoint for the app runtime.
 * - `db` pool: use in routes/services.
 * - `logDatabaseStatus`: lightweight health + table list (no DDL).
 * - `applySchema` / `ensure*`: for migrations CLI and tests only — not called on server start.
 */
export { db } from "../db/connection.js";
import { db } from "../db/connection.js";

export async function logDatabaseStatus() {
  try {
    await db.query("SELECT 1");
    const tablesResult = await db.query(`
      SELECT table_name
      FROM information_schema.tables
      WHERE table_schema = 'public'
      ORDER BY table_name
    `);
    console.log("[db] PostgreSQL connection successful");
    console.log("[db] tables:", tablesResult.rows.map((row) => row.table_name));
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown DB error";
    console.error(`[db] PostgreSQL connection failed: ${message}`);
  }
}

export { applySchema, ensureUsersTable, ensureProjectsDevelopersSchema, ensureBatchTables } from "../db/schema/bootstrap.js";
