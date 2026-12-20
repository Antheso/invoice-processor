/**
 * Developer command: extracts one invoice PDF and prints the result.
 * Usage: `pnpm run extract <path/to/invoice.pdf>`.
 *
 * Uses Claude by default, or a local Ollama model with EXTRACTOR=ollama; reads
 * EXTRACTOR, ANTHROPIC_API_KEY, CLAUDE_MODEL, OLLAMA_BASE_URL and OLLAMA_MODEL
 * from the environment or the repository's `.env`. Only the PDF bytes go to
 * the extractor; the file name never does.
 */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createExtractorFromEnv } from "../src/extraction/index.ts";

const envFile = fileURLToPath(new URL("../../../.env", import.meta.url));

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

const [arg] = process.argv.slice(2);
if (!arg) fail("Usage: pnpm run extract <path/to/invoice.pdf>");

// pnpm runs package scripts from the package directory; resolve the path
// against the directory the command was typed in.
const file = path.resolve(process.env.INIT_CWD ?? process.cwd(), arg);
if (!existsSync(file)) fail(`No such file: ${file}`);
const pdf = readFileSync(file);
if (pdf.subarray(0, 5).toString("latin1") !== "%PDF-") {
  fail(`Not a PDF: ${file}`);
}

if (existsSync(envFile)) process.loadEnvFile(envFile);

let extractor;
try {
  extractor = createExtractorFromEnv();
} catch (error) {
  fail(error instanceof Error ? error.message : String(error));
}

console.error(`Extracting ${path.basename(file)} with ${extractor.model}...`);
const result = await extractor.extract(pdf);
console.log(JSON.stringify(result, null, 2));
if (!result.ok) process.exitCode = 1;
