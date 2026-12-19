/**
 * Starts the API server on port 3000. Reads ANTHROPIC_API_KEY, CLAUDE_MODEL,
 * DATABASE_PATH and INBOX_DIR from the environment or the repository's `.env`.
 * Without an API key the server still runs; only `POST /api/pipeline/run`
 * fails, with a clear error.
 */
import { existsSync, mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createClaudeExtractorFromEnv } from "@invoice-processor/core/extraction";
import { loadConfig, loadSeed } from "@invoice-processor/core/pipeline";
import { openStore } from "@invoice-processor/core/store";
import { buildApp } from "./app.ts";

const envFile = fileURLToPath(new URL("../../../.env", import.meta.url));
if (existsSync(envFile)) process.loadEnvFile(envFile);

const port = 3000;
const config = loadConfig();
const seed = loadSeed(config.seedDir);

const app = buildApp(
  {
    // Like `pnpm run pipeline`, a new database is seeded on first use.
    openStore: () => {
      mkdirSync(path.dirname(config.databasePath), { recursive: true });
      const store = openStore(config.databasePath);
      if (!store.getCompany(seed.company.id)) {
        store.saveCompany(seed.company);
        store.saveSuppliers(seed.company.id, seed.suppliers);
      }
      return store;
    },
    defaultCompanyId: seed.company.id,
    inboxDir: config.inboxDir,
    createExtractor: () => createClaudeExtractorFromEnv(),
  },
  { logger: true },
);

try {
  await app.listen({ port, host: "127.0.0.1" });
} catch (error) {
  console.error(error);
  process.exit(1);
}
