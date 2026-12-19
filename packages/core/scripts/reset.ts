/**
 * Resets the demo: clears the database, seeds the company and suppliers, and
 * refills the inbox from every sample PDF. Usage: `pnpm run reset`.
 */
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { loadConfig, resetDemo } from "../src/pipeline/index.ts";

const envFile = fileURLToPath(new URL("../../../.env", import.meta.url));
if (existsSync(envFile)) process.loadEnvFile(envFile);

const config = loadConfig();
const { inboxFiles } = await resetDemo(config);
console.log(`Database cleared and seeded: ${config.databasePath}`);
console.log(`Inbox refilled with ${inboxFiles} sample PDFs: ${config.inboxDir}`);
