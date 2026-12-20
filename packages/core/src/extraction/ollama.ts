import { z } from "zod";
import { networkMessage } from "../network.ts";
import type { ExtractionResult, Extractor } from "./extractor.ts";
import { parseOutput, runAttempts, type Attempt } from "./output.ts";
import { SYSTEM_PROMPT, USER_INSTRUCTION } from "./prompt.ts";
import { renderPdfPages } from "./render-pages.ts";
import { RawExtractionSchema } from "./schema.ts";

/** Where Ollama listens when `OLLAMA_BASE_URL` is not set. */
export const DEFAULT_OLLAMA_BASE_URL = "http://127.0.0.1:11434";

/** The model used when `OLLAMA_MODEL` is not set: a small vision model. */
export const DEFAULT_OLLAMA_MODEL = "qwen3-vl:8b";

/** A local model on modest hardware can take a while per invoice. */
const TIMEOUT_MS = 5 * 60 * 1000;

/**
 * Ollama's default context (4096 tokens) is too small: each page image takes
 * about 2,600 tokens, and the reply needs room too.
 */
const CONTEXT_TOKENS = 16384;

/**
 * A cap on the reply, thinking included. Healthy replies on the samples used
 * up to about 6,300 tokens; a model stuck thinking in circles is cut off here
 * (and flagged `extraction_invalid`) instead of filling the whole context.
 */
const MAX_OUTPUT_TOKENS = 8192;

/** The JSON schema Ollama constrains the reply to, derived once from the Zod schema. */
const OUTPUT_SCHEMA = z.toJSONSchema(RawExtractionSchema);

export type OllamaExtractorOptions = {
  /** Ollama's address, e.g. `http://192.168.0.10:11434`. */
  baseUrl: string;
  model: string;
  /** Injectable for tests. */
  fetchImpl?: typeof fetch;
  /** Clock for the metadata timestamp; injectable for tests. */
  now?: () => Date;
};

export type OllamaExtractor = Extractor & { readonly model: string };

/** The parts of Ollama's `/api/chat` reply the extractor reads. */
const ChatReplySchema = z.object({
  message: z.object({ content: z.string() }),
  done_reason: z.string().optional(),
});

const ErrorBodySchema = z.object({ error: z.string() });

/**
 * The request: the prompt and one PNG per page, nothing else. No file name,
 * no expected values, no PDF metadata (spec: "Keeping the evals honest").
 */
function buildRequest(model: string, images: Uint8Array[]) {
  return {
    model,
    stream: false,
    format: OUTPUT_SCHEMA,
    // Thinking roughly doubled the time on the sample invoices with the same result.
    think: false,
    options: { temperature: 0, num_ctx: CONTEXT_TOKENS, num_predict: MAX_OUTPUT_TOKENS },
    messages: [
      { role: "system", content: SYSTEM_PROMPT },
      {
        role: "user",
        content: USER_INSTRUCTION,
        images: images.map((image) => Buffer.from(image).toString("base64")),
      },
    ],
  };
}

async function describeHttpError(response: Response): Promise<string> {
  const body = ErrorBodySchema.safeParse(await response.json().catch(() => null));
  const message = body.success ? body.data.error : response.statusText;
  return `Ollama error (HTTP ${response.status}): ${message}`;
}

/**
 * The Ollama implementation of `Extractor`, for a local vision model: renders
 * each PDF page to a PNG, sends the images with the same prompt and output
 * schema as the Claude extractor, and handles the reply the same way
 * (validation, one retry, flags).
 */
export function createOllamaExtractor({
  baseUrl,
  model,
  fetchImpl = fetch,
  now = () => new Date(),
}: OllamaExtractorOptions): OllamaExtractor {
  const url = new URL("/api/chat", baseUrl);
  const label = `ollama/${model}`;

  async function attempt(images: Uint8Array[]): Promise<Attempt> {
    let response: Response;
    try {
      response = await fetchImpl(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(buildRequest(model, images)),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (error) {
      return {
        kind: "failed",
        reason: `Could not reach Ollama at ${url.origin}: ${networkMessage(error)}.`,
        text: null,
      };
    }
    if (!response.ok) {
      return { kind: "failed", reason: await describeHttpError(response), text: null };
    }

    const reply = ChatReplySchema.safeParse(await response.json().catch(() => null));
    if (!reply.success) {
      return { kind: "failed", reason: "Ollama sent a reply in an unknown format.", text: null };
    }
    const text = reply.data.message.content;
    if (reply.data.done_reason === "length") {
      return { kind: "invalid", reason: "The output was cut off at the token limit.", text };
    }
    return parseOutput(text);
  }

  async function extract(pdf: Uint8Array): Promise<ExtractionResult> {
    let images: Uint8Array[];
    try {
      images = await renderPdfPages(pdf);
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      const failure: Attempt = {
        kind: "failed",
        reason: `The PDF could not be read: ${detail}`,
        text: null,
      };
      return runAttempts({ attempt: async () => failure, model: label, now });
    }
    return runAttempts({ attempt: () => attempt(images), model: label, now });
  }

  return { model: label, extract };
}
