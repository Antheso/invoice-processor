/**
 * Where the end-to-end run keeps its database and inbox: a folder of its own,
 * so it never touches the demo data of `pnpm dev`.
 */
import { tmpdir } from "node:os";
import path from "node:path";

const dataDir = path.join(tmpdir(), "invoice-processor-e2e");

export const e2eEnv = {
  DATABASE_PATH: path.join(dataDir, "e2e.db"),
  INBOX_DIR: path.join(dataDir, "inbox"),
  // The pipeline answers each sample PDF with its expected values: no API key, same every run.
  EXTRACTOR: "expected-values",
};
