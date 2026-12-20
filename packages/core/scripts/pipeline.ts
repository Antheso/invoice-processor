/**
 * Processes every new PDF in the inbox and prints a summary.
 * Usage: `pnpm run pipeline` (`pnpm pipeline` is a pnpm built-in).
 *
 * Reads ANTHROPIC_API_KEY, CLAUDE_MODEL, DATABASE_PATH and INBOX_DIR from the
 * environment or the repository's `.env`.
 */
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createClaudeExtractorFromEnv } from "../src/extraction/index.ts";
import { formatSummary, loadConfig, runPipelineCommand } from "../src/pipeline/index.ts";

const envFile = fileURLToPath(new URL("../../../.env", import.meta.url));
if (existsSync(envFile)) process.loadEnvFile(envFile);

try {
  const extractor = createClaudeExtractorFromEnv();
  const config = loadConfig();
  console.error(`Processing ${config.inboxDir} with ${extractor.model}...`);
  const summary = await runPipelineCommand(config, extractor);
  console.log(formatSummary(summary));
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
