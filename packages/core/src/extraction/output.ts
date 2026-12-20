import type { FlagCode } from "../flags.ts";
import type { ExtractionMetadata, ExtractionResult } from "./extractor.ts";
import { normalizeExtraction } from "./normalize.ts";
import { PROMPT_VERSION } from "./prompt.ts";
import { RawExtractionSchema, type RawExtraction } from "./schema.ts";

/** How many times invalid output is requested again before giving up. */
const INVALID_OUTPUT_RETRIES = 1;

/** The outcome of one request to a model, whichever model it was. */
export type Attempt =
  | { kind: "valid"; raw: RawExtraction; text: string }
  | { kind: "invalid"; reason: string; text: string }
  | { kind: "failed"; reason: string; text: string | null };

/** Reads a reply's text. Only Zod-validated output counts as valid. */
export function parseOutput(text: string): Attempt {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return { kind: "invalid", reason: "The output is not valid JSON.", text };
  }
  const parsed = RawExtractionSchema.safeParse(json);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .slice(0, 5)
      .map((issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`);
    return {
      kind: "invalid",
      reason: `The output does not match the schema: ${issues.join("; ")}.`,
      text,
    };
  }
  return { kind: "valid", raw: parsed.data, text };
}

/**
 * Runs `attempt`, asking once more if the output is invalid, and turns the
 * outcome into an `ExtractionResult`: normalized fields, or a hard
 * `extraction_invalid` / `extraction_failed` flag.
 */
export async function runAttempts({
  attempt,
  model,
  now,
}: {
  attempt: () => Promise<Attempt>;
  model: string;
  now: () => Date;
}): Promise<ExtractionResult> {
  let result = await attempt();
  let lastText = result.text;
  for (let retry = 0; result.kind === "invalid" && retry < INVALID_OUTPUT_RETRIES; retry++) {
    result = await attempt();
    lastText = result.text ?? lastText;
  }

  const metadata: ExtractionMetadata = {
    model,
    promptVersion: PROMPT_VERSION,
    timestamp: now().toISOString(),
  };
  if (result.kind === "valid") {
    return { ok: true, fields: normalizeExtraction(result.raw), rawOutput: result.text, metadata };
  }
  const code: FlagCode = result.kind === "invalid" ? "extraction_invalid" : "extraction_failed";
  return {
    ok: false,
    flag: { code, severity: "hard", reason: result.reason },
    rawOutput: lastText,
    metadata,
  };
}
