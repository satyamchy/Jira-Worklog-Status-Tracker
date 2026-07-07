import { PromptTemplate } from "@langchain/core/prompts";
import { JsonOutputParser } from "@langchain/core/output_parsers";
import { z } from "zod";
import { getLlm, LLM_CONFIG } from "../config/llm.js";

export const LLM_REVIEW_PROMPT_VERSION = "worklog-review-v1";

const SIGNALS = [
    "specific_task_named",
    "mentions_deliverable",
    "mentions_test_or_validation",
    "mentions_blocker_or_decision",
    "too_generic",
    "too_short",
    "repetitive_or_boilerplate",
    "aligned_to_child_ticket",
    "aligned_to_parent_ticket",
    "not_aligned_to_ticket",
    "parent_context_unavailable",
    "duration_comment_mismatch"
];

export const worklogReviewSchema = z.object({
    classification: z.enum(["VALID", "SUSPICIOUS"]),
    qualityScore: z.coerce.number().min(0).max(100).transform((v) => Math.round(v)),
    confidence: z.coerce.number().min(0).max(100).transform((v) => Math.round(v)),
    alignment: z.enum(["CHILD_TICKET", "PARENT_TICKET", "BOTH", "UNRELATED"]),
    reason: z.string().trim().min(1).max(240),
    signals: z.array(z.enum(SIGNALS)).default([])
});

function truncate(value, maxChars = LLM_CONFIG.reviewMaxInputChars) {
    const s = String(value ?? "").trim();
    if (s.length <= maxChars) return s;
    return `${s.slice(0, maxChars)}\n[truncated]`;
}

function withTimeout(promise, timeoutMs) {
    let timer;
    const timeout = new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(`LLM review timed out after ${timeoutMs}ms`)), timeoutMs);
    });
    return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

export function validateWorklogReviewOutput(output) {
    const parsed = worklogReviewSchema.safeParse(output);
    if (!parsed.success) {
        const issue = parsed.error.issues[0];
        throw new Error(`Invalid LLM review output: ${issue?.path?.join(".") || "output"} ${issue?.message || ""}`.trim());
    }
    return parsed.data;
}

/**
 * Optional LLM categorization using LangChain prompt + chain.
 * Keep this thin and readable so we can swap models later.
 */

export async function categorizeDescriptionWithLlm(params) {
    const llm = getLlm();
    const prompt = PromptTemplate.fromTemplate(`
You are reviewing Jira worklog notes for process quality.
Return ONLY valid JSON. Do not use markdown or prose outside JSON.

Required JSON format:
{{
  "classification": "VALID" | "SUSPICIOUS",
  "qualityScore": 0,
  "confidence": 0,
  "alignment": "CHILD_TICKET" | "PARENT_TICKET" | "BOTH" | "UNRELATED",
  "reason": "one short reviewer-facing sentence",
  "signals": ["specific_task_named"]
}}

Rubric:
- VALID means the note is specific, reviewable, and aligned to the child ticket, parent ticket, or both.
- SUSPICIOUS means the note is vague, repetitive, boilerplate, unrelated to both child and parent, or implausible for the logged duration.
- Parent-aligned work can be VALID if it clearly supports the parent goal even when the child issue summary is narrower.
- Missing parent context must not penalize the developer; use signal parent_context_unavailable when relevant.
- Judge worklog note quality and alignment only. Do not judge developer productivity.
- Use only these signals: {allowedSignals}

Child issue:
Key: {issueKey}
Summary: {issueSummary}
Description excerpt: {issueDescription}

Parent issue:
Key: {parentIssueKey}
Summary: {parentSummary}
Description excerpt: {parentDescription}

Worklog:
Time spent seconds: {timeSpentSeconds}
Note: {description}
`);

    const chain = prompt.pipe(llm).pipe(new JsonOutputParser());
    const output = await withTimeout(
        chain.invoke({
            allowedSignals: SIGNALS.join(", "),
            issueKey: params.issueKey ?? "",
            issueSummary: truncate(params.issueSummary, 800),
            issueDescription: truncate(params.issueDescription, 1600),
            parentIssueKey: params.parentIssueKey ?? "",
            parentSummary: truncate(params.parentSummary, 800),
            parentDescription: truncate(params.parentDescription, 1200),
            timeSpentSeconds: Number(params.timeSpentSeconds ?? 0),
            description: truncate(params.description, 1600)
        }),
        LLM_CONFIG.reviewTimeoutMs
    );
    const review = validateWorklogReviewOutput(output);
    return {
        ...review,
        model: LLM_CONFIG.modelName,
        promptVersion: LLM_REVIEW_PROMPT_VERSION
    };
}
