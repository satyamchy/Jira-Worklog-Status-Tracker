import { Router } from "express";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { authenticate, authorize, ROLES_ALL } from "../middleware/auth.js";
import { asyncHandler } from "../middleware/async-handler.js";
import { db } from "../services/db.js";

const router = Router();

/** Resolve optional project label to stored project_key. */
async function resolveProjectNameForStorage(projectName) {
  if (projectName == null) return null;
  const t = String(projectName).trim();
  if (t === "") return null;
  const byKey = await db.query(`SELECT project_key FROM projects WHERE project_key = $1`, [t.toUpperCase()]);
  if (byKey.rows[0]) return byKey.rows[0].project_key;
  const byDisplay = await db.query(
    `SELECT project_key FROM projects WHERE LOWER(TRIM(COALESCE(NULLIF(TRIM(project_name), ''), NULLIF(TRIM(name), '')))) = LOWER(TRIM($1)) LIMIT 1`,
    [t]
  );
  if (byDisplay.rows[0]) return byDisplay.rows[0].project_key;
  return t;
}

const engineerSelect = `
      SELECT
        d.id,
        u.name,
        u.email,
        u.role AS "appRole",
        d.jira_account_id AS "jiraAccountId",
        p.project_key AS "projectJiraKey",
        COALESCE(NULLIF(TRIM(p.project_name), ''), NULLIF(TRIM(p.name), ''), p.project_key, '') AS "projectName",
        NULLIF(TRIM(u.employee_id), '') AS "employeeId",
        NULLIF(TRIM(d.manager_name), '') AS "managerName",
        NULLIF(TRIM(p.manager_name), '') AS "projectManagerName",
        CASE WHEN LOWER(TRIM(COALESCE(u.status, 'active'))) = 'inactive' THEN 'INACTIVE' ELSE 'ACTIVE' END AS status,
        COALESCE(d.send_email_reminders, true) AS "sendEmailReminders"
      FROM developers d
      LEFT JOIN users u ON u.id = d.user_id
      LEFT JOIN projects p ON p.id = d.project_id
`;

function buildEngineerListClause(query) {
  const conditions = [];
  const params = [];
  let i = 1;

  const projectKey = typeof query.projectKey === "string" ? query.projectKey.trim().toUpperCase() : "";
  if (projectKey) {
    conditions.push(`UPPER(TRIM(COALESCE(p.project_key, ''))) = $${i++}`);
    params.push(projectKey);
  }

  const status = typeof query.status === "string" ? query.status.trim().toLowerCase() : "all";
  if (status === "active") {
    conditions.push(`(
      (u.id IS NOT NULL AND LOWER(TRIM(COALESCE(u.status, 'active'))) <> 'inactive')
      OR (d.user_id IS NULL AND UPPER(TRIM(COALESCE(d.status, ''))) = 'ACTIVE')
    )`);
  } else if (status === "inactive") {
    conditions.push(`(
      (u.id IS NOT NULL AND LOWER(TRIM(COALESCE(u.status, ''))) = 'inactive')
      OR (d.user_id IS NULL AND UPPER(TRIM(COALESCE(d.status, ''))) = 'INACTIVE')
    )`);
  }

  const role = typeof query.role === "string" ? query.role.trim().toLowerCase() : "all";
  if (role === "admin") {
    conditions.push(`u.role = 'admin'`);
  } else if (role === "developer") {
    conditions.push(`(u.id IS NULL OR u.role = 'developer')`);
  }

  const q = typeof query.q === "string" ? query.q.trim() : "";
  if (q !== "") {
    conditions.push(`(
      COALESCE(u.name, d.name, '') ILIKE $${i}
      OR COALESCE(u.email, d.email, '') ILIKE $${i}
      OR COALESCE(p.project_key::text, '') ILIKE $${i}
      OR COALESCE(d.jira_account_id::text, '') ILIKE $${i}
      OR COALESCE(p.manager_name::text, '') ILIKE $${i}
    )`);
    params.push(`%${q}%`);
    i += 1;
  }

  const whereClause = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
  return { whereClause, params };
}

const listEngineers = asyncHandler(async (req, res) => {
  const page = Math.max(1, Number(req.query.page) || 1);
  const pageSize = Math.min(100, Math.max(1, Number(req.query.pageSize) || 20));
  const offset = (page - 1) * pageSize;

  const { whereClause, params } = buildEngineerListClause({
    projectKey: req.query.projectKey,
    status: req.query.status,
    role: req.query.role,
    q: req.query.q
  });

  const countResult = await db.query(
    `
    SELECT COUNT(*)::int AS total
    FROM developers d
    LEFT JOIN users u ON u.id = d.user_id
    LEFT JOIN projects p ON p.id = d.project_id
    ${whereClause}
  `,
    params
  );

  const listResult = await db.query(
    `
    ${engineerSelect}
    ${whereClause}
    ORDER BY d.id DESC
    LIMIT $${params.length + 1} OFFSET $${params.length + 2}
  `,
    [...params, pageSize, offset]
  );

  res.json({
    rows: listResult.rows,
    total: countResult.rows[0].total,
    page,
    pageSize
  });
});

const updateEngineerSchema = z.object({
  name: z.string().min(1).optional(),
  email: z.string().email().optional(),
  role: z.enum(["admin", "developer"]).optional(),
  status: z.enum(["ACTIVE", "INACTIVE"]).optional(),
  jiraAccountId: z.union([z.string(), z.null()]).optional(),
  managerName: z.union([z.string(), z.null()]).optional(),
  projectName: z.union([z.string(), z.null()]).optional(),
  employeeId: z.union([z.string(), z.null()]).optional(),
  adminPassword: z.string().min(8).optional(),
  sendEmailReminders: z.boolean().optional()
});

const updateEngineer = asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1) {
    res.status(400).json({ message: "Invalid developer id" });
    return;
  }
  const parsed = updateEngineerSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ message: "Invalid input", errors: parsed.error.flatten() });
    return;
  }
  const patch = parsed.data;

  const devRow = await db.query(`SELECT id, user_id FROM developers WHERE id = $1`, [id]);
  if (!devRow.rows[0]) {
    res.status(404).json({ message: "Developer not found" });
    return;
  }
  const userId = devRow.rows[0].user_id;
  if (!userId) {
    res.status(400).json({ message: "Developer record is missing user link; contact support" });
    return;
  }

  const userRow = await db.query(`SELECT id, password_hash, role FROM users WHERE id = $1`, [userId]);
  const ur = userRow.rows[0];
  if (!ur) {
    res.status(400).json({ message: "User not found for this developer" });
    return;
  }

  if (patch.role === "admin") {
    const needsPw = !ur.password_hash;
    if (needsPw && (!patch.adminPassword || patch.adminPassword.length < 8)) {
      res.status(400).json({ message: "Password is required (min 8 characters) when role is admin" });
      return;
    }
  }

  const client = await db.connect();
  try {
    await client.query("BEGIN");

    if (patch.name !== undefined) {
      await client.query(`UPDATE users SET name = $1 WHERE id = $2`, [patch.name.trim(), userId]);
    }
    if (patch.email !== undefined) {
      await client.query(`UPDATE users SET email = LOWER(TRIM($1)) WHERE id = $2`, [patch.email.trim(), userId]);
    }
    if (patch.employeeId !== undefined) {
      await client.query(`UPDATE users SET employee_id = $1 WHERE id = $2`, [
        patch.employeeId == null ? "" : String(patch.employeeId).trim(),
        userId
      ]);
    }
    if (patch.status !== undefined) {
      const st = patch.status === "INACTIVE" ? "inactive" : "active";
      await client.query(`UPDATE users SET status = $1 WHERE id = $2`, [st, userId]);
    }
    if (patch.role !== undefined) {
      if (patch.role === "admin") {
        if (patch.adminPassword) {
          const hash = await bcrypt.hash(patch.adminPassword, 10);
          await client.query(`UPDATE users SET role = 'admin', password_hash = $1 WHERE id = $2`, [hash, userId]);
        } else {
          await client.query(`UPDATE users SET role = 'admin' WHERE id = $1`, [userId]);
        }
      } else {
        await client.query(`UPDATE users SET role = 'developer' WHERE id = $1`, [userId]);
      }
    }
    if (patch.adminPassword && patch.role !== "admin") {
      const hash = await bcrypt.hash(patch.adminPassword, 10);
      await client.query(`UPDATE users SET password_hash = $1 WHERE id = $2`, [hash, userId]);
    }

    const dFields = [];
    const dVals = [];
    let di = 1;
    if (patch.jiraAccountId !== undefined) {
      dFields.push(`jira_account_id = $${di++}`);
      const v = patch.jiraAccountId == null ? null : String(patch.jiraAccountId).trim();
      dVals.push(v === "" ? null : v);
    }
    if (patch.managerName !== undefined) {
      dFields.push(`manager_name = $${di++}`);
      dVals.push(patch.managerName == null ? "" : String(patch.managerName).trim());
    }
    if (patch.projectName !== undefined) {
      const resolved =
        patch.projectName == null || String(patch.projectName).trim() === ""
          ? null
          : await resolveProjectNameForStorage(patch.projectName);
      dFields.push(`project_name = $${di++}`);
      dVals.push(resolved);
      if (resolved) {
        const pr = await client.query(`SELECT id FROM projects WHERE project_key = $1`, [resolved]);
        dFields.push(`project_id = $${di++}`);
        dVals.push(pr.rows[0]?.id ?? null);
      } else {
        dFields.push(`project_id = $${di++}`);
        dVals.push(null);
      }
    }
    if (patch.status !== undefined) {
      dFields.push(`status = $${di++}`);
      dVals.push(patch.status);
    }
    if (patch.name !== undefined) {
      dFields.push(`name = $${di++}`);
      dVals.push(patch.name.trim());
    }
    if (patch.email !== undefined) {
      dFields.push(`email = $${di++}`);
      dVals.push(patch.email.trim().toLowerCase());
    }
    if (patch.sendEmailReminders !== undefined) {
      dFields.push(`send_email_reminders = $${di++}`);
      dVals.push(Boolean(patch.sendEmailReminders));
    }

    if (dFields.length > 0) {
      dVals.push(id);
      await client.query(`UPDATE developers SET ${dFields.join(", ")} WHERE id = $${di}`, dVals);
    }

    await client.query("COMMIT");
  } catch (e) {
    await client.query("ROLLBACK");
    if (e && typeof e === "object" && "code" in e && e.code === "23505") {
      res.status(409).json({ message: "Duplicate email or conflicting unique constraint" });
      return;
    }
    throw e;
  } finally {
    client.release();
  }

  const row = await db.query(`${engineerSelect} WHERE d.id = $1`, [id]);
  res.json(row.rows[0]);
});

const deleteEngineer = asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1) {
    res.status(400).json({ message: "Invalid developer id" });
    return;
  }
  const del = await db.query(`DELETE FROM developers WHERE id = $1 RETURNING id`, [id]);
  if (!del.rows[0]) {
    res.status(404).json({ message: "Developer not found" });
    return;
  }
  res.status(204).end();
});

router.get("/", authenticate, authorize(ROLES_ALL), listEngineers);
router.patch("/:id", authenticate, authorize(["admin"]), updateEngineer);
router.delete("/:id", authenticate, authorize(["admin"]), deleteEngineer);

export default router;
