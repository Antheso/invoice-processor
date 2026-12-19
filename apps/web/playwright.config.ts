/**
 * The end-to-end test of the main demo path (`pnpm test:e2e`). Local only, not
 * in CI. It starts its own API server (with the stub extractor and its own
 * database and inbox) and review UI, so stop `pnpm dev` first: both need
 * port 3000.
 */
import { defineConfig, devices } from "@playwright/test";
import { e2eEnv } from "./e2e/env.ts";

const repoRoot = new URL("../..", import.meta.url).pathname;
const webPort = 5174;

export default defineConfig({
  testDir: "./e2e",
  testMatch: "*.e2e.ts",
  // One test that walks the app's shared state from start to end.
  workers: 1,
  forbidOnly: true,
  reporter: "list",
  use: {
    baseURL: `http://localhost:${webPort}`,
    trace: "retain-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: [
    {
      command: "pnpm --filter @invoice-processor/server start",
      cwd: repoRoot,
      env: e2eEnv,
      url: "http://127.0.0.1:3000/api/health",
      // Never test against a running `pnpm dev`: it has the real extractor and data.
      reuseExistingServer: false,
      stdout: "ignore",
    },
    {
      command: `pnpm exec vite --port ${webPort} --strictPort`,
      url: `http://localhost:${webPort}`,
      reuseExistingServer: false,
    },
  ],
});
