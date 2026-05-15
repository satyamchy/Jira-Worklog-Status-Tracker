import { PromptTemplate } from "@langchain/core/prompts";
import { JsonOutputParser } from "@langchain/core/output_parsers";
import { getLlm } from "../config/llm.js";
/**
 * Optional LLM categorization using LangChain prompt + chain.
 * Keep this thin and readable so we can swap models later.
 */

export async function categorizeDescriptionWithLlm(params) {
    try {
        const llm = getLlm();
        const prompt = PromptTemplate.fromTemplate(`
        You are classifying Jira worklog descriptions.
        Return ONLY valid JSON.
        Format:
        {
        "category": "ON_TIME" | "SUSPICIOUS",
        "reason": "short reason only"
        }

        Rules:
        - Use ON_TIME if the work description is meaningful and specific.
        - Use SUSPICIOUS if the description is vague, repetitive, generic, unrealistic, or low quality.
        - Keep reason concise.
        - Do not add explanations outside JSON.
        - Do not use markdown.

        Issue: {issueKey}
        Summary: {issueSummary}
        issueDescription: {issueDescription}
        Description: {description}
        `);

        const chain = prompt.pipe(llm).pipe(new JsonOutputParser());

        const output = await chain.invoke({
            issueKey: params.issueKey,
            issueSummary: params.issueSummary,
            issueDescription: params.issueDescription,
            description: params.description
        });
    return output;
} catch (error) {

    return {
      category: "SUSPICIOUS",
      reason: "LLM response parsing failed."
    };
  }
}
