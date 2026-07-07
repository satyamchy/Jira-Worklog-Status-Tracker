import dotenv from "dotenv";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
// Try backend/.env first (current working directory), then project-root .env.
dotenv.config({ path: path.resolve(process.cwd(), ".env") });
if (!process.env.JWT_SECRET) {
    dotenv.config({ path: path.resolve(__dirname, "../../../.env") });
}
const schema = z.object({
    NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
    PORT: z.coerce.number().default(4000),
    JWT_SECRET: z.string().min(10),
    JWT_EXPIRES_IN: z.string().default("1d"),
    DATABASE_URL: z.string().min(1),
    /** Optional global fallback when a project has no stored credentials (prefer per-project settings). */
    JIRA_BASE_URL: z.string().optional().default(""),
    JIRA_EMAIL: z.string().optional().default(""),
    JIRA_API_TOKEN: z.string().optional().default(""),
    JIRA_PROJECT_KEYS: z.string().optional(),
    ENABLE_EMAIL_NOTIFICATIONS: z.coerce.boolean().default(false),
    ENABLE_LLM_ANALYSIS: z.coerce.boolean().default(false),
    ENABLE_LANGCHAIN_LLM: z.coerce.boolean().default(false),
    AWS_REGION: z.string().optional(),
    AWS_ACCESS_KEY_ID: z.string().optional(),
    AWS_SECRET_ACCESS_KEY: z.string().optional(),
    SES_FROM_EMAIL: z.string().optional(),
    OPENAI_API_KEY: z.string().optional(),
    OPENAI_MODEL: z.string().default("gpt-4o-mini"),
    OPENAI_TEMPERATURE: z.coerce.number().default(0),
    LLM_REVIEW_MAX_INPUT_CHARS: z.coerce.number().int().positive().default(6000),
    LLM_REVIEW_BATCH_LIMIT: z.coerce.number().int().nonnegative().default(200),
    LLM_REVIEW_TIMEOUT_MS: z.coerce.number().int().positive().default(20000),
    LLM_REVIEW_MIN_WORDS: z.coerce.number().int().positive().default(7),
    LLM_REVIEW_AMBIGUOUS_MIN_WORDS: z.coerce.number().int().positive().default(20),
    DAILY_BATCH_CRON: z.string().default("0 19 * * *"),
    DEFAULT_USER_TIMEZONE: z.string().default("Asia/Kolkata"),
    /** First-run admin when no `admin` exists (override in production). */
    BOOTSTRAP_ADMIN_NAME: z.string().min(1).default("Administrator"),
    BOOTSTRAP_ADMIN_EMAIL: z.string().email().default("admin@example.com"),
    BOOTSTRAP_ADMIN_PASSWORD: z.string().min(8).default("ChangeMe!Admin1"),
    /** Comma-separated browser origins allowed to call the API (e.g. Vite dev server or production UI URL). */
    CORS_ORIGIN: z.string().default("http://localhost:5173")
});
export const env = schema.parse(process.env);
