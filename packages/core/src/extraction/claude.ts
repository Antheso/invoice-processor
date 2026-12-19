import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import type { FlagCode } from "../flags.ts";
import type { ExtractionMetadata, ExtractionResult, Extractor } from "./extractor.ts";
import { normalizeExtraction } from "./normalize.ts";
import { PROMPT_VERSION, SYSTEM_PROMPT, USER_INSTRUCTION } from "./prompt.ts";
import { RawExtractionSchema, type RawExtraction } from "./schema.ts";

/** The model used when `CLAUDE_MODEL` is not set. */
export const DEFAULT_MODEL = "claude-sonnet-5-5";

/**
 * Room for the model's thinking (adaptive by default on current models) plus
 * the JSON, while a non-streaming request stays under the SDK's timeouts.
 */
const MAX_TOKENS = 16000;

/** How many times invalid output is requested again before giving up. */
const INVALID_OUTPUT_RETRIES = 1;

/** The slice of the SDK client the extractor uses; tests pass a stub. */
export type MessagesClient = {
  messages: {
    create(params: Anthropic.MessageCreateParamsNonStreaming): Promise<Anthropic.Message>;
  };
};

export type ClaudeExtractorOptions = {
  client: MessagesClient;
  model?: string;
  /** Clock for the metadata timestamp; injectable for tests. */
  now?: () => Date;
};

export type ClaudeExtractor = Extractor & { readonly model: string };

/** The JSON schema the reply must match, derived once from the Zod schema. */
const OUTPUT_SCHEMA = zodOutputFormat(RawExtractionSchema).schema;

/** One request's outcome. */
type Attempt =
  | { kind: "valid"; raw: RawExtraction; text: string }
  | { kind: "invalid"; reason: string; text: string }
  | { kind: "failed"; reason: string; text: string | null };

/**
 * The request: the prompt and the PDF, nothing else. No file name, no
 * expected values, no document title or context (spec: "Keeping the evals
 * honest"). A test asserts on exactly this shape.
 */
function buildRequest(model: string, pdf: Uint8Array): Anthropic.MessageCreateParamsNonStreaming {
  return {
    model,
    max_tokens: MAX_TOKENS,
    system: SYSTEM_PROMPT,
    messages: [
      {
        role: "user",
        content: [
          {
            type: "document",
            source: {
              type: "base64",
              media_type: "application/pdf",
              data: Buffer.from(pdf).toString("base64"),
            },
          },
          { type: "text", text: USER_INSTRUCTION },
        ],
      },
    ],
    output_config: { format: { type: "json_schema", schema: OUTPUT_SCHEMA } },
  };
}

/** Reads and validates one reply. Only Zod-validated output counts as valid. */
function readReply(message: Anthropic.Message): Attempt {
  const text = message.content
    .flatMap((block) => (block.type === "text" ? [block.text] : []))
    .join("");

  if (message.stop_reason === "refusal") {
    const category = message.stop_details?.category ?? "unspecified";
    return { kind: "failed", reason: `The model declined the request (${category}).`, text };
  }
  if (message.stop_reason === "max_tokens") {
    return { kind: "invalid", reason: "The output was cut off at the token limit.", text };
  }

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

function describeApiError(error: Anthropic.AnthropicError): string {
  if (error instanceof Anthropic.APIError && error.status !== undefined) {
    return `Claude API error (HTTP ${error.status}): ${error.message}`;
  }
  return `Claude API request failed: ${error.message}`;
}

/**
 * The Claude implementation of `Extractor`: sends the prompt and the PDF with
 * a structured-output schema, validates the reply with Zod (requesting once
 * more if it is invalid) and converts it to normalized fields.
 *
 * Rate limits, overload and connection errors are retried by the SDK itself
 * (`maxRetries`); whatever still fails comes back as `extraction_failed`.
 */
export function createClaudeExtractor({
  client,
  model = DEFAULT_MODEL,
  now = () => new Date(),
}: ClaudeExtractorOptions): ClaudeExtractor {
  async function attempt(pdf: Uint8Array): Promise<Attempt> {
    try {
      return readReply(await client.messages.create(buildRequest(model, pdf)));
    } catch (error) {
      // Only SDK errors become flags; anything else is a bug and propagates.
      if (error instanceof Anthropic.AnthropicError) {
        return { kind: "failed", reason: describeApiError(error), text: null };
      }
      throw error;
    }
  }

  async function extract(pdf: Uint8Array): Promise<ExtractionResult> {
    let result = await attempt(pdf);
    let lastText = result.text;
    for (let retry = 0; result.kind === "invalid" && retry < INVALID_OUTPUT_RETRIES; retry++) {
      result = await attempt(pdf);
      lastText = result.text ?? lastText;
    }

    const metadata: ExtractionMetadata = {
      model,
      promptVersion: PROMPT_VERSION,
      timestamp: now().toISOString(),
    };
    if (result.kind === "valid") {
      return {
        ok: true,
        fields: normalizeExtraction(result.raw),
        rawOutput: result.text,
        metadata,
      };
    }
    const code: FlagCode = result.kind === "invalid" ? "extraction_invalid" : "extraction_failed";
    return {
      ok: false,
      flag: { code, severity: "hard", reason: result.reason },
      rawOutput: lastText,
      metadata,
    };
  }

  return { model, extract };
}

/**
 * Builds the Claude extractor from environment variables: `ANTHROPIC_API_KEY`
 * (required) and `CLAUDE_MODEL` (defaults to Claude Sonnet 5.5). Loading
 * `.env` is up to the entry point.
 */
export function createClaudeExtractorFromEnv(
  env: Record<string, string | undefined> = process.env,
): ClaudeExtractor {
  const apiKey = env.ANTHROPIC_API_KEY?.trim();
  if (!apiKey) {
    throw new Error(
      "ANTHROPIC_API_KEY is not set. Copy .env.example to .env and add your Claude API key.",
    );
  }
  const model = env.CLAUDE_MODEL?.trim() || DEFAULT_MODEL;
  return createClaudeExtractor({ client: new Anthropic({ apiKey }), model });
}
