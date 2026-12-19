import { readFileSync } from "node:fs";

/**
 * Version of the extraction prompt, stored with every extraction. Bump it
 * whenever `prompt.md`, `USER_INSTRUCTION` or the descriptions in `schema.ts`
 * change, so results from different prompts are never mixed up.
 */
export const PROMPT_VERSION = "extract-v1";

/** The system prompt, kept in `prompt.md` so it is easy to review. */
export const SYSTEM_PROMPT = readFileSync(new URL("./prompt.md", import.meta.url), "utf8");

/** The text sent after the PDF in the user message. */
export const USER_INSTRUCTION = "Extract the invoice fields from the attached document.";
