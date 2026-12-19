import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { AccountingClient } from "../accounting.ts";
import type { Extractor } from "../extraction/extractor.ts";
import { openStore } from "../store/index.ts";
import { loadConfig, resetDemo, runPipelineCommand, type Config } from "./demo.ts";

const company = { id: "company-001", name: "UAB A", vatNumber: "LT100000000011" };
const supplier = {
  id: "supplier-001",
  companyId: "company-001",
  name: "UAB S",
  vatNumber: "LT123456715",
  country: "LT",
  address: "Vilnius",
};

let root: string;
let config: Config;
beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), "demo-"));
  const seedDir = path.join(root, "seed");
  mkdirSync(seedDir);
  writeFileSync(path.join(seedDir, "company.json"), JSON.stringify(company));
  writeFileSync(path.join(seedDir, "suppliers.json"), JSON.stringify([supplier]));
  for (const [set, names] of [
    ["dev", ["inv-001.pdf", "inv-002.pdf"]],
    ["holdout", ["inv-003.pdf"]],
  ] as const) {
    mkdirSync(path.join(root, "samples", set), { recursive: true });
    for (const name of names) writeFileSync(path.join(root, "samples", set, name), `%PDF-${name}`);
  }
  config = {
    databasePath: path.join(root, "test.db"),
    inboxDir: path.join(root, "inbox"),
    seedDir,
    samplesDir: path.join(root, "samples"),
    erpBaseUrl: "http://erp.invalid",
  };
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const failingExtractor: Extractor = {
  extract: async () => ({
    ok: false,
    flag: { code: "extraction_failed", severity: "hard", reason: "offline" },
    rawOutput: null,
    metadata: { model: "stub", promptVersion: "1", timestamp: "2026-01-20T10:00:00.000Z" },
  }),
};

const accounting: AccountingClient = {
  postEntry: async () => ({ ok: false, error: "unreachable", message: "not used" }),
};

describe("loadConfig", () => {
  it("defaults to the repository's data folder and honours overrides", () => {
    const defaults = loadConfig({});
    expect(defaults.inboxDir).toMatch(/data[/\\]inbox$/);
    expect(defaults.databasePath).toMatch(/data[/\\]invoice-processor\.db$/);
    expect(defaults.erpBaseUrl).toBe("http://127.0.0.1:3000/mock-erp");
    expect(path.isAbsolute(defaults.inboxDir)).toBe(true);

    const custom = loadConfig({
      INBOX_DIR: "/tmp/in",
      DATABASE_PATH: "/tmp/x.db",
      ERP_BASE_URL: "http://erp.test/mock-erp",
    });
    expect(custom.erpBaseUrl).toBe("http://erp.test/mock-erp");
    expect(custom.inboxDir).toBe("/tmp/in");
    expect(custom.databasePath).toBe("/tmp/x.db");
  });
});

describe("resetDemo", () => {
  it("clears the database, seeds the company and suppliers, and refills the inbox", async () => {
    mkdirSync(config.inboxDir);
    writeFileSync(path.join(config.inboxDir, "old.pdf"), "%PDF-old");
    resetDemo(config);
    await runPipelineCommand(config, failingExtractor, accounting);

    resetDemo(config);

    expect(readdirSync(config.inboxDir).sort()).toEqual([
      "inv-001.pdf",
      "inv-002.pdf",
      "inv-003.pdf",
    ]);
    const store = openStore(config.databasePath);
    try {
      expect(store.getCompany(company.id)).toEqual(company);
      expect(store.listSuppliers(company.id)).toEqual([supplier]);
      expect(store.listInvoices(company.id)).toEqual([]);
    } finally {
      store.close();
    }
  });
});

describe("runPipelineCommand", () => {
  it("processes the inbox for the seeded company, then skips it on a second run", async () => {
    resetDemo(config);

    const first = await runPipelineCommand(config, failingExtractor, accounting);
    const second = await runPipelineCommand(config, failingExtractor, accounting);

    expect(first.processed.map((file) => [file.fileName, file.status])).toEqual([
      ["inv-001.pdf", "flagged"],
      ["inv-002.pdf", "flagged"],
      ["inv-003.pdf", "flagged"],
    ]);
    expect(second.processed).toEqual([]);
    expect(second.skipped).toHaveLength(3);
  });

  it("seeds the company itself when the database is new", async () => {
    mkdirSync(config.inboxDir);
    const summary = await runPipelineCommand(config, failingExtractor, accounting);
    expect(summary).toEqual({ processed: [], skipped: [] });
  });

  it("explains how to fill a missing inbox", async () => {
    await expect(runPipelineCommand(config, failingExtractor, accounting)).rejects.toThrow(
      /pnpm run reset/,
    );
  });
});
