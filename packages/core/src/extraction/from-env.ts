import { createClaudeExtractorFromEnv } from "./claude.ts";
import type { Extractor } from "./extractor.ts";
import { createOllamaExtractor, DEFAULT_OLLAMA_BASE_URL, DEFAULT_OLLAMA_MODEL } from "./ollama.ts";

type Env = Record<string, string | undefined>;

function ollamaBaseUrl(env: Env): string {
  const value = env.OLLAMA_BASE_URL?.trim() || DEFAULT_OLLAMA_BASE_URL;
  const url = URL.parse(value);
  if (!url || (url.protocol !== "http:" && url.protocol !== "https:")) {
    throw new Error(
      `OLLAMA_BASE_URL must be an http URL such as ${DEFAULT_OLLAMA_BASE_URL}, got "${value}".`,
    );
  }
  return url.origin;
}

/**
 * Builds the extractor chosen by `EXTRACTOR`: `claude` (the default; reads
 * `ANTHROPIC_API_KEY` and `CLAUDE_MODEL`) or `ollama` (a local model; reads
 * `OLLAMA_BASE_URL` and `OLLAMA_MODEL`). Loading `.env` is up to the entry
 * point.
 */
export function createExtractorFromEnv(
  env: Env = process.env,
): Extractor & { readonly model: string } {
  const choice = env.EXTRACTOR?.trim() || "claude";
  switch (choice) {
    case "claude":
      return createClaudeExtractorFromEnv(env);
    case "ollama":
      return createOllamaExtractor({
        baseUrl: ollamaBaseUrl(env),
        model: env.OLLAMA_MODEL?.trim() || DEFAULT_OLLAMA_MODEL,
      });
    default:
      throw new Error(`Unknown EXTRACTOR "${choice}". Use "claude" or "ollama".`);
  }
}
