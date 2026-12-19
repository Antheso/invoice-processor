/**
 * Starts the API server on port 3000. Reads ANTHROPIC_API_KEY, CLAUDE_MODEL,
 * DATABASE_PATH, INBOX_DIR and ERP_BASE_URL from the environment or the repository's `.env`.
 * Without an API key the server still runs; only `POST /api/pipeline/run`
 * fails, with a clear error.
 */
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createClaudeExtractorFromEnv } from "@invoice-processor/core/extraction";
import { loadConfig, loadSeed, openSeededStore } from "@invoice-processor/core/pipeline";
import { buildApp } from "./app.ts";
import { createHttpAccountingClient } from "./mock-erp/http-client.ts";
import { openLedger } from "./mock-erp/ledger.ts";

const envFile = fileURLToPath(new URL("../../../.env", import.meta.url));
if (existsSync(envFile)) process.loadEnvFile(envFile);

const port = 3000;
const config = loadConfig();
const seed = loadSeed(config.seedDir);

const app = buildApp(
  {
    // Like `pnpm run pipeline`, a new database is seeded on first use.
    openStore: () => openSeededStore(config.databasePath, seed),
    defaultCompanyId: seed.company.id,
    inboxDir: config.inboxDir,
    createExtractor: () => createClaudeExtractorFromEnv(),
    // The mock ERP keeps its ledger in the same SQLite file, in its own table.
    openLedger: () => openLedger(config.databasePath),
    // Pipeline runs post to the mock ERP over HTTP (by default this server's own).
    createAccountingClient: () => createHttpAccountingClient(config.erpBaseUrl),
  },
  { logger: true },
);

try {
  await app.listen({ port, host: "127.0.0.1" });
} catch (error) {
  console.error(error);
  process.exit(1);
}
