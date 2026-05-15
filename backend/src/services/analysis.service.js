// import { env } from "../config/env.js";
// const AnalysisClassification = {
//     EARLY: "EARLY",
//     ON_TIME: "ON_TIME",
//     LATE_BUT_GENUINE: "LATE_BUT_GENUINE",
//     SUSPICIOUS: "SUSPICIOUS",
//     UNVERIFIED: "UNVERIFIED"
// };
// function normalizeText(input) {
//     return input.toLowerCase().replace(/\s+/g, " ").trim();
// }
// function jaccardSimilarity(a, b) {
//     const aSet = new Set(normalizeText(a).split(" ").filter(Boolean));
//     const bSet = new Set(normalizeText(b).split(" ").filter(Boolean));
//     if (aSet.size === 0 || bSet.size === 0)
//         return 0;
//     let intersection = 0;
//     for (const token of aSet) {
//         if (bSet.has(token))
//             intersection += 1;
//     }
//     const union = new Set([...aSet, ...bSet]).size;
//     return union === 0 ? 0 : intersection / union;
// }
// async function askLlmLateGenuine(input) {
//     if (!env.OPENAI_API_KEY) {
//         throw new Error("OPENAI_API_KEY is missing.");
//     }
//     const prompt = [
//         "Classify if this late worklog is genuine or suspicious.",
//         "Return strict JSON only with keys: classification, confidence, rationale.",
//         `classification must be one of: LATE_BUT_GENUINE, SUSPICIOUS`,
//         `issueKey: ${input.issueKey}`,
//         `issueSummary: ${input.issueSummary}`,
//         `issueStatus: ${input.issueStatus}`,
//         `timeSpentSeconds: ${input.timeSpentSeconds}`,
//         `expectedMinutes: ${input.expectedMinutes}`,
//         `comment: ${input.comment}`,
//         `historicalComments: ${input.historicalComments.slice(0, 5).join(" || ")}`
//     ].join("\n");
//     const response = await fetch("https://api.openai.com/v1/responses", {
//         method: "POST",
//         headers: {
//             "Content-Type": "application/json",
//             Authorization: `Bearer ${env.OPENAI_API_KEY}`
//         },
//         body: JSON.stringify({
//             model: env.OPENAI_MODEL,
//             input: prompt
//         })
//     });
//     if (!response.ok) {
//         throw new Error(`OpenAI call failed with status ${response.status}`);
//     }
//     const data = (await response.json());
//     const fallbackText = data.output
//         ?.flatMap((entry) => entry.content ?? [])
//         .find((c) => c.type === "output_text" || c.type === "text")
//         ?.text ?? "{}";
//     const parsed = JSON.parse(data.output_text ?? fallbackText);
//     const classification = parsed.classification === AnalysisClassification.SUSPICIOUS
//         ? AnalysisClassification.SUSPICIOUS
//         : AnalysisClassification.LATE_BUT_GENUINE;
//     const confidence = typeof parsed.confidence === "number" ? parsed.confidence : 0.5;
//     const rationale = parsed.rationale ?? "LLM evaluated late log.";
//     return { classification, confidence, rationale };
// }
// export async function evaluateWorklog(input) {
//     const flags = [];
//     const normalizedComment = normalizeText(input.comment);
//     let maxSimilarity = 0;
//     for (const historical of input.historicalComments) {
//         const score = jaccardSimilarity(normalizedComment, historical);
//         if (score > maxSimilarity)
//             maxSimilarity = score;
//     }
//     if (maxSimilarity >= 0.92) {
//         flags.push("high_comment_similarity");
//     }
//     const expectedSeconds = input.expectedMinutes * 60;
//     if (input.timeSpentSeconds < expectedSeconds * 0.75) {
//         return {
//             classification: AnalysisClassification.EARLY,
//             similarityScore: maxSimilarity,
//             rationale: "Time spent is significantly below expected timeframe.",
//             flags
//         };
//     }
//     if (input.timeSpentSeconds <= expectedSeconds) {
//         return {
//             classification: AnalysisClassification.ON_TIME,
//             similarityScore: maxSimilarity,
//             rationale: "Time spent is within expected timeframe.",
//             flags
//         };
//     }
//     if (flags.includes("high_comment_similarity")) {
//         return {
//             classification: AnalysisClassification.SUSPICIOUS,
//             similarityScore: maxSimilarity,
//             rationale: "Late log with highly repetitive comment pattern.",
//             flags
//         };
//     }
//     try {
//         const llm = await askLlmLateGenuine(input);
//         return {
//             classification: llm.classification,
//             similarityScore: maxSimilarity,
//             llmConfidence: llm.confidence,
//             rationale: llm.rationale,
//             flags
//         };
//     }
//     catch {
//         return {
//             classification: AnalysisClassification.UNVERIFIED,
//             similarityScore: maxSimilarity,
//             rationale: "LLM evaluation unavailable.",
//             flags: [...flags, "llm_unavailable"]
//         };
//     }
// }
