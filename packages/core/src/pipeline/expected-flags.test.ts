/**
 * The rules against the ground truth: the full sample set (dev and holdout)
 * goes through the pipeline with a stub extractor that returns each PDF's
 * expected fields, and every invoice must get exactly its expected flags.
 *
 * This test reads the expected values on purpose. It checks the rules, not
 * extraction, and lives outside the extraction code path. It compares flag
 * codes only, so a failure shows no field values.
 */
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import type { AccountingClient } from "../accounting.ts";
import type { Extractor } from "../extraction/extractor.ts";
import { ExpectedInvoiceSchema, type ExpectedInvoice } from "../samples/expected.ts";
import { samplePaths } from "../samples/generate.ts";
import { openStore } from "../store/index.ts";
import { listInboxPdfs } from "./inbox.ts";
import { loadConfig, loadSeed, resetDemo, type Config } from "./demo.ts";
import { runPipeline } from "./run.ts";

const rootDir = path.resolve(import.meta.dirname, "../../../..");

function readExpected(): ExpectedInvoice[] {
  return (["dev", "holdout"] as const).flatMap((set) =>
    ExpectedInvoiceSchema.array().parse(
      JSON.parse(readFileSync(path.join(rootDir, samplePaths.expected(set)), "utf8")),
    ),
  );
}

let workDir: string;
let config: Config;
beforeEach(() => {
  workDir = mkdtempSync(path.join(tmpdir(), "expected-flags-"));
  config = {
    ...loadConfig({}),
    databasePath: path.join(workDir, "test.db"),
    inboxDir: path.join(workDir, "inbox"),
  };
});
afterEach(() => rmSync(workDir, { recursive: true, force: true }));

it("raises exactly the expected flags on every sample invoice", async () => {
  resetDemo(config);
  const expected = readExpected();
  const byFile = new Map(expected.map((invoice) => [invoice.file, invoice]));

  // The stub answers from the PDF bytes alone, like a real extractor.
  const fieldsByHash = new Map(
    listInboxPdfs(config.inboxDir).map((file) => {
      const bytes = readFileSync(path.join(config.inboxDir, file));
      const fields = byFile.get(file)?.fields;
      if (!fields) throw new Error(`No expected values for ${file}`);
      return [createHash("sha256").update(bytes).digest("hex"), fields];
    }),
  );
  const extractor: Extractor = {
    async extract(pdf) {
      const fields = fieldsByHash.get(createHash("sha256").update(pdf).digest("hex"));
      if (!fields) throw new Error("Unknown PDF");
      return {
        ok: true,
        fields,
        rawOutput: "{}",
        metadata: { model: "stub", promptVersion: "stub", timestamp: new Date().toISOString() },
      };
    },
  };

  const accounting: AccountingClient = {
    postEntry: async (companyId, entry) => ({
      ok: true,
      entry: { ...entry, id: entry.invoiceId, companyId, postedAt: new Date().toISOString() },
    }),
  };

  const store = openStore(config.databasePath);
  try {
    const { company } = loadSeed(config.seedDir);
    const summary = await runPipeline({
      store,
      extractor,
      companyId: company.id,
      inboxDir: config.inboxDir,
      accounting,
    });

    const actual = Object.fromEntries(
      summary.processed.map((file) => [file.fileName, file.flags.map((flag) => flag.code).sort()]),
    );
    const wanted = Object.fromEntries(
      expected.map((invoice) => [invoice.file, [...invoice.expectedFlags].sort()]),
    );
    expect(summary.processed).toHaveLength(expected.length);
    expect(actual).toEqual(wanted);
    // The clean invoices are posted; every other one waits for review.
    const statuses = Object.fromEntries(
      summary.processed.map((file) => [file.fileName, file.status]),
    );
    expect(statuses).toEqual(
      Object.fromEntries(
        expected.map((invoice) => [
          invoice.file,
          invoice.expectedFlags.length === 0 ? "posted" : "flagged",
        ]),
      ),
    );
  } finally {
    store.close();
  }
});
