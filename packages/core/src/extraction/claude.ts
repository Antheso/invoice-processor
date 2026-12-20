import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import type { ExtractionResult, Extractor } from "./extractor.ts";
import { parseOutput, runAttempts, type Attempt } from "./output.ts";
import { SYSTEM_PROMPT, USER_INSTRUCTION } from "./prompt.ts";
import { RawExtractionSchema } from "./schema.ts";

/** The model used when `CLAUDE_MODEL` is not set. */
export const DEFAULT_MODEL = "claude-sonnet-5-5";

/**
 * Room for the model's thinking (adaptive by default on current models) plus
 * the JSON, while a non-streaming request stays under the SDK's timeouts.
 */
const MAX_TOKENS = 16000;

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

/** Reads one reply: refusals and cut-off output first, then the JSON. */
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
  return parseOutput(text);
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

  function extract(pdf: Uint8Array): Promise<ExtractionResult> {
    return runAttempts({ attempt: () => attempt(pdf), model, now });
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
