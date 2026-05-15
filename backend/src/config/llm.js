import { ChatOpenAI } from "@langchain/openai";
import { ChatGroq } from "@langchain/groq";
import { env } from "./env.js";

/**
 * Centralized LLM variables so future model/provider updates are easy.
 * Keep all model knobs in one place.
 */
export const LLM_CONFIG = {
    provider: "openai",
    modelName: env.OPENAI_MODEL,
    temperature: env.OPENAI_TEMPERATURE,
    apiKey: env.OPENAI_API_KEY
};
/** * Returns a configured LangChain OpenAI chat model instance.
 */
export function getLlm() {
    if (!LLM_CONFIG.apiKey) {
        throw new Error("OPENAI_API_KEY missing. Add it in .env to enable LLM calls.");
    }
    // return new ChatOpenAI({
    //     apiKey: LLM_CONFIG.apiKey,
    //     model: LLM_CONFIG.modelName,
    //     temperature: LLM_CONFIG.temperature
    // });
    return new ChatGroq({
        apiKey: LLM_CONFIG.apiKey,
        model: "llama-3.1-8b-instant",
        temperature: 0
    });
}
