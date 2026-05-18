import { Router } from "express";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { authenticate, authorize, ROLES_ALL } from "../middleware/auth.js";
import { asyncHandler } from "../middleware/async-handler.js";
import { db } from "../services/db.js";
import { buildJiraCredentials, checkProjectExists, fetchAllProjects,normalizeJiraBaseUrl } from "../services/jira.service.js";

const router = Router();

const listProjects = asyncHandler(async (_req, res) => {
  const result = await db.query(`
    SELECT
      p.id,
      COALESCE(NULLIF(TRIM(p.project_name), ''), NULLIF(TRIM(p.name), '')) AS "projectName",
      p.project_key AS "projectKey",
      p.manager_name AS "managerName",
      CASE WHEN p.started_date IS NULL THEN NULL ELSE to_char(p.started_date, 'YYYY-MM-DD') END AS "startedDate",
      p.description,
      p.jira_base_url AS "jiraUrl",
      p.jira_email AS "jiraEmail",
      (p.jira_api_token IS NOT NULL AND TRIM(p.jira_api_token) <> '') AS "jiraCredentialsSet",
      COUNT(d.id) FILTER (
        WHERE (
          (u.id IS NOT NULL AND LOWER(TRIM(COALESCE(u.status, 'active'))) <> 'inactive')
          OR (d.user_id IS NULL AND UPPER(TRIM(COALESCE(d.status, ''))) = 'ACTIVE')
        )
      )::int AS "activeEngineerCount",
      CASE
        WHEN p.created_at IS NOT NULL AND p.last_successful_sync_at > p.created_at
        THEN to_char(p.last_successful_sync_at, 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
        ELSE NULL
      END AS "lastSyncedAt"
    FROM projects p
    LEFT JOIN developers d ON d.project_id = p.id
    LEFT JOIN users u ON u.id = d.user_id
    GROUP BY p.id
    ORDER BY p.project_name
  `);
  res.json({ projects: result.rows });
});

const jiraFieldsSchema = z.object({
  jiraUrl: z.string().min(1, "Project URL is required"),
  jiraEmail: z.string().email("Valid email is required"),
  jiraApiToken: z.string().min(1, "API token is required")
});

const saveProjectSchema = z.object({
  projectName: z.string().min(1),
  projectKey: z.string().min(1),
  managerName: z.string().optional().nullable().default(""),
  startedDate: z.union([z.string(), z.null()]).optional(),
  description: z.string().optional().nullable(),
  ...jiraFieldsSchema.shape
});

const validateJiraBodySchema = z.object({
  projectKey: z.string().min(1),
  ...jiraFieldsSchema.shape
});

/** Validate URL + email + token + key against Jira, then report DB duplicate. Prefer POST (token not in URL). */
const validateJiraCredentials = asyncHandler(async (req, res) => {
  const parsed = validateJiraBodySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ message: "Invalid input", errors: parsed.error.flatten() });
    return;
  }
  const { projectKey, jiraUrl, jiraEmail, jiraApiToken } = parsed.data;
  const key = projectKey.trim().toUpperCase();
  let creds;
  try {
    creds = buildJiraCredentials(jiraUrl, jiraEmail, jiraApiToken);
  } catch (e) {
    res.status(400).json({ message: e instanceof Error ? e.message : "Invalid Jira credentials" });
    return;
  }
  const existing = await db.query(`SELECT id FROM projects WHERE project_key = $1 LIMIT 1`, [key]);
  // const projects = await fetchAllProjects(creds);
  // console.log("Existing projects in DB:", projects); 

  const jiraProject = await checkProjectExists(key, creds);
  console.log("Jira check result:", jiraProject);
  res.json({
    projectKey: key,
    existsInDb: Boolean(existing.rows[0]),
    existsInJira: jiraProject.exists,
    jiraCheckSuccess: jiraProject.success,
    message: jiraProject.message ?? jiraProject.error
  });
});

// /** @deprecated Use POST /validate-jira — GET cannot safely send API token. */
// const checkProjectKey = asyncHandler(async (req, res) => {
//   const projectKey = typeof req.query.projectKey === "string" ? req.query.projectKey.trim().toUpperCase() : "";
//   if (!projectKey) {
//     res.status(400).json({ message: "projectKey query param is required" });
//     return;
//   }
//   const existing = await db.query(`SELECT id FROM projects WHERE project_key = $1 LIMIT 1`, [projectKey]);
//   let jiraProject;
//   try {
//     jiraProject = await checkProjectExists(projectKey, null);
//   } catch (e) {
//     res.status(400).json({
//       projectKey,
//       existsInDb: Boolean(existing.rows[0]),
//       existsInJira: false,
//       jiraCheckSuccess: false,
//       message: e instanceof Error ? e.message : "Jira credentials missing"
//     });
//     return;
//   }
//   res.json({
//     projectKey,
//     existsInDb: Boolean(existing.rows[0]),
//     existsInJira: jiraProject.exists,
//     jiraCheckSuccess: jiraProject.success,
//     message: jiraProject.message
//   });
// });

const createProjectEngineerSchema = z.object({
  name: z.string().min(1),
  email: z.string().email(),
  role: z.enum(["admin", "developer"]).default("developer"),
  status: z.enum(["ACTIVE", "INACTIVE"]).default("ACTIVE"),
  jiraAccountId: z.string().optional(),
  managerName: z.string().optional(),
  employeeId: z.string().optional(),
  adminPassword: z.string().min(8).optional(),
  sendEmailReminders: z.boolean().optional()
});

const createProjectEngineer = asyncHandler(async (req, res) => {
  const projectKey = String(req.params.projectKey ?? "").trim().toUpperCase();
  if (!projectKey) {
    res.status(400).json({ message: "Invalid project key" });
    return;
  }
  const parsed = createProjectEngineerSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ message: "Invalid input", errors: parsed.error.flatten() });
    return;
  }
  const body = parsed.data;
  const emailNorm = body.email.trim().toLowerCase();
  const userStatus = body.status === "INACTIVE" ? "inactive" : "active";

  const projRes = await db.query(`SELECT id, project_key FROM projects WHERE project_key = $1`, [projectKey]);
  if (!projRes.rows[0]) {
    res.status(404).json({ message: `Project '${projectKey}' not found` });
    return;
  }
  const { id: projectId, project_key: projKey } = projRes.rows[0];

  const existingUser = await db.query(
    `SELECT id, password_hash, role FROM users WHERE LOWER(TRIM(email)) = $1 LIMIT 1`,
    [emailNorm]
  );
  const eu = existingUser.rows[0];

  if (body.role === "admin") {
    const needsPw = !eu || !eu.password_hash;
    if (needsPw && (!body.adminPassword || body.adminPassword.length < 8)) {
      res.status(400).json({ message: "Password is required (min 8 characters) when role is admin" });
      return;
    }
  }

  const client = await db.connect();
  try {
    await client.query("BEGIN");
    const locked = await client.query(
      `SELECT id, password_hash, role FROM users WHERE LOWER(TRIM(email)) = $1 FOR UPDATE`,
      [emailNorm]
    );
    const user = locked.rows[0];
    let userId;

    if (user) {
      userId = user.id;
      await client.query(
        `UPDATE users SET name = $1, employee_id = COALESCE(NULLIF(TRIM($2), ''), employee_id), status = $3 WHERE id = $4`,
        [body.name.trim(), (body.employeeId ?? "").trim(), userStatus, userId]
      );
      if (body.role === "admin") {
        if (body.adminPassword) {
          const hash = await bcrypt.hash(body.adminPassword, 10);
          await client.query(`UPDATE users SET role = 'admin', password_hash = $1 WHERE id = $2`, [hash, userId]);
        } else if (!user.password_hash) {
          await client.query("ROLLBACK");
          res.status(400).json({ message: "Password is required to promote this account to admin" });
          return;
        } else {
          await client.query(`UPDATE users SET role = 'admin' WHERE id = $1`, [userId]);
        }
      }
    } else {
      let passwordHash = null;
      const role = body.role === "admin" ? "admin" : "developer";
      if (body.role === "admin" && body.adminPassword) {
        passwordHash = await bcrypt.hash(body.adminPassword, 10);
      }
      const ins = await client.query(
        `INSERT INTO users (name, email, password_hash, role, employee_id, status)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING id`,
        [body.name.trim(), emailNorm, passwordHash, role, (body.employeeId ?? "").trim(), userStatus]
      );
      userId = ins.rows[0].id;
    }

    const dup = await client.query(
      `SELECT id FROM developers WHERE user_id = $1 AND project_id = $2 LIMIT 1`,
      [userId, projectId]
    );
    if (dup.rows[0]) {
      await client.query("ROLLBACK");
      res.status(409).json({ message: "This user is already assigned to this project" });
      return;
    }

    const jiraId =
      body.jiraAccountId && String(body.jiraAccountId).trim() !== "" ? String(body.jiraAccountId).trim() : null;
    const mgr = body.managerName?.trim() ?? "";

    const devIns = await client.query(
      `
      INSERT INTO developers (
        user_id, project_id, jira_account_id, manager_name, productivity_score, project_name, name, email, status, send_email_reminders
      )
      VALUES ($1, $2, $3, $4, 70, $5, $6, $7, $8, $9)
      RETURNING id
    `,
      [
        userId,
        projectId,
        jiraId,
        mgr,
        projKey,
        body.name.trim(),
        emailNorm,
        body.status,
        body.sendEmailReminders !== false
      ]
    );

    await client.query("COMMIT");

    const row = await db.query(
      `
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
      JOIN users u ON u.id = d.user_id
      LEFT JOIN projects p ON p.id = d.project_id
      WHERE d.id = $1
    `,
      [devIns.rows[0].id]
    );

    res.status(201).json(row.rows[0]);
  } catch (e) {
    await client.query("ROLLBACK");
    if (e && typeof e === "object" && "code" in e && e.code === "23505") {
      res.status(409).json({ message: "Duplicate or conflicting record" });
      return;
    }
    throw e;
  } finally {
    client.release();
  }
});

const createProject = asyncHandler(async (req, res) => {
  const parsed = saveProjectSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ message: "Invalid input", errors: parsed.error.flatten() });
    return;
  }
  const { projectName, projectKey, managerName, startedDate, description, jiraUrl, jiraEmail, jiraApiToken } =
    parsed.data;
  const key = projectKey.trim().toUpperCase();
  const started = startedDate == null || startedDate === "" ? null : String(startedDate).slice(0, 10);

  let creds;
  try {
    creds = buildJiraCredentials(jiraUrl, jiraEmail, jiraApiToken);
  } catch (e) {
    res.status(400).json({ message: e instanceof Error ? e.message : "Invalid Jira credentials" });
    return;
  }
  

  const jiraProject = await checkProjectExists(key, creds);
  if (!jiraProject.success) {
    res.status(502).json({ message: jiraProject.message ?? "Failed to validate project in Jira" });
    return;
  }
  if (!jiraProject.exists) {
    res.status(400).json({ message: jiraProject.message ?? `Project '${key}' does not exist in Jira` });
    return;
  }

  const existing = await db.query(`SELECT id FROM projects WHERE project_key = $1 LIMIT 1`, [key]);
  if (existing.rows[0]) {
    res.status(409).json({ message: `Project key '${key}' already exists in database` });
    return;
  }

  const baseUrl = normalizeJiraBaseUrl(jiraUrl);
  try {
    const pn = projectName.trim();
    const insert = await db.query(
      `
      INSERT INTO projects (
        project_key, project_name, name, manager_name, started_date, description,
        jira_base_url, jira_email, jira_api_token, last_successful_sync_at
      )
      VALUES ($1, $2, $2, $3, $4, $5, $6, $7, $8, (CURRENT_TIMESTAMP - INTERVAL '1 month'))
      RETURNING id,
        COALESCE(NULLIF(TRIM(project_name), ''), NULLIF(TRIM(name), '')) AS "projectName",
        project_key AS "projectKey",
        manager_name AS "managerName",
        to_char(started_date, 'YYYY-MM-DD') AS "startedDate",
        description,
        jira_base_url AS "jiraUrl",
        jira_email AS "jiraEmail",
        (jira_api_token IS NOT NULL AND TRIM(jira_api_token) <> '') AS "jiraCredentialsSet",
        CASE
          WHEN created_at IS NOT NULL AND last_successful_sync_at > created_at
          THEN to_char(last_successful_sync_at, 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
          ELSE NULL
        END AS "lastSyncedAt"
    `,
      [key, pn, (managerName ?? "").trim() || "", started, description ?? null, baseUrl, creds.email, creds.apiToken]
    );
    const row = insert.rows[0];
    res.status(201).json({ ...row, activeEngineerCount: 0 });
  } catch (e) {
    if (e && typeof e === "object" && "code" in e && e.code === "23505") {
      res.status(409).json({ message: "A project with this key already exists" });
      return;
    }
    throw e;
  }
});

const updateProjectSchema = z.object({
  projectName: z.string().min(1).optional(),
  managerName: z.string().optional().nullable(),
  startedDate: z.union([z.string(), z.null()]).optional(),
  description: z.string().nullable().optional(),
  jiraUrl: z.string().min(1).optional(),
  jiraEmail: z.string().email().optional(),
  jiraApiToken: z.string().min(1).optional()
});

const updateProject = asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1) {
    res.status(400).json({ message: "Invalid project id" });
    return;
  }
  const parsed = updateProjectSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ message: "Invalid input", errors: parsed.error.flatten() });
    return;
  }
  const patch = parsed.data;
  const existing = await db.query(
    `SELECT id, project_key, jira_base_url, jira_email, jira_api_token FROM projects WHERE id = $1`,
    [id]
  );
  if (!existing.rows[0]) {
    res.status(404).json({ message: "Project not found" });
    return;
  }
  const projRow = existing.rows[0];
  const projectKey = projRow.project_key;

  const nextUrl = patch.jiraUrl !== undefined ? normalizeJiraBaseUrl(patch.jiraUrl) : projRow.jira_base_url;
  const nextEmail = patch.jiraEmail !== undefined ? patch.jiraEmail.trim() : projRow.jira_email;
  const nextToken =
    patch.jiraApiToken !== undefined ? patch.jiraApiToken.trim() : projRow.jira_api_token ?? "";

  if (patch.jiraUrl !== undefined || patch.jiraEmail !== undefined || patch.jiraApiToken !== undefined) {
    try {
      const creds = buildJiraCredentials(nextUrl ?? "", nextEmail ?? "", nextToken ?? "");
      const jiraProject = await checkProjectExists(projectKey, creds);
      if (!jiraProject.success) {
        res.status(502).json({ message: jiraProject.message ?? "Failed to validate Jira credentials" });
        return;
      }
      if (!jiraProject.exists) {
        res.status(400).json({ message: jiraProject.message ?? "Project key not found in Jira with these credentials" });
        return;
      }
    } catch (e) {
      res.status(400).json({ message: e instanceof Error ? e.message : "Invalid Jira credentials" });
      return;
    }
  }

  const fields = [];
  const values = [];
  let i = 1;
  if (patch.projectName !== undefined) {
    const pn = patch.projectName.trim();
    fields.push(`project_name = $${i++}`);
    values.push(pn);
    fields.push(`name = $${i++}`);
    values.push(pn);
  }
  if (patch.managerName !== undefined) {
    fields.push(`manager_name = $${i++}`);
    values.push(patch.managerName == null ? "" : String(patch.managerName).trim());
  }
  if (patch.startedDate !== undefined) {
    fields.push(`started_date = $${i++}`);
    const sd = patch.startedDate == null || patch.startedDate === "" ? null : String(patch.startedDate).slice(0, 10);
    values.push(sd);
  }
  if (patch.description !== undefined) {
    fields.push(`description = $${i++}`);
    values.push(patch.description);
  }
  if (patch.jiraUrl !== undefined) {
    fields.push(`jira_base_url = $${i++}`);
    values.push(nextUrl);
  }
  if (patch.jiraEmail !== undefined) {
    fields.push(`jira_email = $${i++}`);
    values.push(nextEmail);
  }
  if (patch.jiraApiToken !== undefined) {
    fields.push(`jira_api_token = $${i++}`);
    values.push(nextToken);
  }
  if (fields.length === 0) {
    res.status(400).json({ message: "No fields to update" });
    return;
  }
  fields.push(`updated_at = CURRENT_TIMESTAMP`);
  values.push(id);
  await db.query(`UPDATE projects SET ${fields.join(", ")} WHERE id = $${i}`, values);

  const countRow = await db.query(
    `
    SELECT COUNT(d.id) FILTER (
      WHERE (
        (u.id IS NOT NULL AND LOWER(TRIM(COALESCE(u.status, 'active'))) <> 'inactive')
        OR (d.user_id IS NULL AND UPPER(TRIM(COALESCE(d.status, ''))) = 'ACTIVE')
      )
    )::int AS c
    FROM developers d
    JOIN projects p ON p.id = $1 AND d.project_id = p.id
    LEFT JOIN users u ON u.id = d.user_id
  `,
    [id]
  );
  const full = await db.query(
    `
    SELECT id,
      COALESCE(NULLIF(TRIM(project_name), ''), NULLIF(TRIM(name), '')) AS "projectName",
      project_key AS "projectKey",
      manager_name AS "managerName",
      to_char(started_date, 'YYYY-MM-DD') AS "startedDate",
      description,
      jira_base_url AS "jiraUrl",
      jira_email AS "jiraEmail",
      (jira_api_token IS NOT NULL AND TRIM(jira_api_token) <> '') AS "jiraCredentialsSet",
      CASE
        WHEN created_at IS NOT NULL AND last_successful_sync_at > created_at
        THEN to_char(last_successful_sync_at, 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
        ELSE NULL
      END AS "lastSyncedAt"
    FROM projects WHERE id = $1
  `,
    [id]
  );
  res.json({ ...full.rows[0], activeEngineerCount: countRow.rows[0].c });
});

const deleteProject = asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1) {
    res.status(400).json({ message: "Invalid project id" });
    return;
  }
  const proj = await db.query(`SELECT project_key FROM projects WHERE id = $1`, [id]);
  if (!proj.rows[0]) {
    res.status(404).json({ message: "Project not found" });
    return;
  }
  const { project_key: projectKey } = proj.rows[0];
  const cnt = await db.query(`SELECT COUNT(*)::int AS c FROM developers WHERE project_id = $1`, [id]);
  if (cnt.rows[0].c > 0) {
    res.status(409).json({ message: "Remove or reassign engineers before deleting this project" });
    return;
  }
  await db.query(`DELETE FROM projects WHERE id = $1`, [id]);
  res.status(204).end();
});

router.get("/", authenticate, authorize(ROLES_ALL), listProjects);
router.post("/validate-jira", authenticate, authorize(["admin"]), validateJiraCredentials);
router.post("/:projectKey/engineers", authenticate, authorize(["admin"]), createProjectEngineer);
router.post("/", authenticate, authorize(["admin"]), createProject);
router.patch("/:id", authenticate, authorize(["admin"]), updateProject);
router.delete("/:id", authenticate, authorize(["admin"]), deleteProject);

export default router;
