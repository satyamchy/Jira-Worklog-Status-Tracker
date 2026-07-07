import { ChatOpenAI } from "@langchain/openai";
import { env } from "./env.js";

/**
 * Centralized LLM variables so future model/provider updates are easy.
 * Keep all model knobs in one place.
 */
export const LLM_CONFIG = {
    provider: "openai",
    modelName: env.OPENAI_MODEL,
    temperature: env.OPENAI_TEMPERATURE,
    apiKey: env.OPENAI_API_KEY,
    reviewMaxInputChars: env.LLM_REVIEW_MAX_INPUT_CHARS,
    reviewBatchLimit: env.LLM_REVIEW_BATCH_LIMIT,
    reviewTimeoutMs: env.LLM_REVIEW_TIMEOUT_MS,
    reviewMinWords: env.LLM_REVIEW_MIN_WORDS,
    reviewAmbiguousMinWords: env.LLM_REVIEW_AMBIGUOUS_MIN_WORDS
};
/** * Returns a configured LangChain OpenAI chat model instance.
 */
export function getLlm() {
    if (!LLM_CONFIG.apiKey) {
        throw new Error("OPENAI_API_KEY missing. Add it in .env to enable LLM calls.");
    }
    return new ChatOpenAI({
        apiKey: LLM_CONFIG.apiKey,
        model: LLM_CONFIG.modelName,
        temperature: LLM_CONFIG.temperature
    });
}
