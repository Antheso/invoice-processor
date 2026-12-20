/**
 * Processes every new PDF in the inbox and prints a summary.
 * Usage: `pnpm run pipeline` (`pnpm pipeline` is a pnpm built-in).
 *
 * Invoices without flags are posted to the mock ERP over HTTP, at
 * ERP_BASE_URL (default: the local server, `pnpm dev`). If the server isn't
 * running, those invoices are flagged `posting_failed` instead.
 *
 * Extracts with Claude by default, or a local Ollama model with
 * EXTRACTOR=ollama. Reads EXTRACTOR, ANTHROPIC_API_KEY, CLAUDE_MODEL,
 * OLLAMA_BASE_URL, OLLAMA_MODEL, DATABASE_PATH, INBOX_DIR and ERP_BASE_URL from
 * the environment or the repository's `.env`.
 */
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createExtractorFromEnv } from "@invoice-processor/core/extraction";
import { formatSummary, loadConfig, runPipelineCommand } from "@invoice-processor/core/pipeline";
import { createHttpAccountingClient } from "../src/mock-erp/http-client.ts";

const envFile = fileURLToPath(new URL("../../../.env", import.meta.url));
if (existsSync(envFile)) process.loadEnvFile(envFile);

try {
  const extractor = createExtractorFromEnv();
  const config = loadConfig();
  console.error(`Processing ${config.inboxDir} with ${extractor.model}...`);
  const accounting = createHttpAccountingClient(config.erpBaseUrl);
  const summary = await runPipelineCommand(config, extractor, accounting);
  console.log(formatSummary(summary));
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
