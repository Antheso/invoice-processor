/**
 * `pnpm eval`: runs the configured extractor on every sample invoice (dev and
 * holdout), scores the results against the expected values, prints the
 * scores and saves the results to `evals/results/<timestamp>-<model>.json`.
 * Pass `--show-holdout` to print holdout mismatches too; don't while tuning
 * the prompt.
 *
 * Reads EXTRACTOR, ANTHROPIC_API_KEY, CLAUDE_MODEL, OLLAMA_BASE_URL and
 * OLLAMA_MODEL from the environment or the repository's `.env`.
 */
import { createExtractorFromEnv, PROMPT_VERSION } from "@invoice-processor/core/extraction";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadExpected } from "../src/expected.ts";
import { formatReport, resultsFile, resultsFileName } from "../src/report.ts";
import { runEval } from "../src/run-eval.ts";
import { listSamples } from "../src/samples.ts";

const root = fileURLToPath(new URL("../../", import.meta.url));
const envFile = path.join(root, ".env");
const samplesDir = path.join(root, "data", "samples");
const expectedDir = path.join(root, "evals", "expected");
const resultsDir = path.join(root, "evals", "results");

const args = process.argv.slice(2);
const unknown = args.filter((arg) => arg !== "--show-holdout");
if (unknown.length > 0) {
  console.error(`Unknown argument: ${unknown.join(" ")}. Usage: pnpm eval [--show-holdout]`);
  process.exit(1);
}

if (existsSync(envFile)) process.loadEnvFile(envFile);

let extractor;
try {
  extractor = createExtractorFromEnv();
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}

const samples = listSamples(samplesDir);
// A local model serves one request at a time anyway; Claude takes a few at once.
const concurrency = extractor.model.startsWith("ollama/") ? 1 : 3;
const startedAt = new Date().toISOString();
console.error(`Extracting ${samples.length} sample invoices with ${extractor.model}...`);

let done = 0;
const run = await runEval({
  extractor,
  samples,
  concurrency,
  loadExpected: () => loadExpected(expectedDir),
  onResult: () => {
    done += 1;
    console.error(`  ${done}/${samples.length}`);
  },
});

const fileName = resultsFileName(startedAt, extractor.model);
const info = {
  model: extractor.model,
  promptVersion: PROMPT_VERSION,
  startedAt,
  finishedAt: new Date().toISOString(),
  file: path.join("evals", "results", fileName),
  showHoldout: args.includes("--show-holdout"),
};
mkdirSync(resultsDir, { recursive: true });
writeFileSync(
  path.join(resultsDir, fileName),
  `${JSON.stringify(resultsFile(run, info), null, 2)}\n`,
);
console.log(formatReport(run, info));
