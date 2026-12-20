/**
 * The pipeline and reset commands over the repository's demo data: where the
 * database, inbox, seed and samples live, and the two operations on them.
 * The CLI scripts and (later) the HTTP API call these.
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { CompanySchema, SupplierSchema, type Company, type Supplier } from "../company.ts";
import type { Extractor } from "../extraction/extractor.ts";
import { openStore, type Store } from "../store/index.ts";
import { listInboxPdfs } from "./inbox.ts";
import { runPipeline, type PipelineSummary } from "./run.ts";

const REPO_ROOT = fileURLToPath(new URL("../../../../", import.meta.url));

/** The sample sets copied into the inbox on reset. */
const SAMPLE_SETS = ["dev", "holdout"] as const;

export type Config = {
  /** The SQLite file. */
  databasePath: string;
  /** The pipeline's input folder. */
  inboxDir: string;
  /** Holds `company.json` and `suppliers.json`. */
  seedDir: string;
  /** Holds the `dev` and `holdout` sample PDFs. */
  samplesDir: string;
};

/**
 * Reads the configuration from the environment: `DATABASE_PATH` (default
 * `data/invoice-processor.db`) and `INBOX_DIR` (default `data/inbox`).
 * Relative paths are resolved against the repository root.
 */
export function loadConfig(env: Record<string, string | undefined> = process.env): Config {
  const fromRoot = (value: string) => path.resolve(REPO_ROOT, value);
  return {
    databasePath: fromRoot(env.DATABASE_PATH || "data/invoice-processor.db"),
    inboxDir: fromRoot(env.INBOX_DIR || "data/inbox"),
    seedDir: fromRoot("data/seed"),
    samplesDir: fromRoot("data/samples"),
  };
}

export type Seed = { company: Company; suppliers: Supplier[] };

export function loadSeed(seedDir: string): Seed {
  const read = (name: string): unknown =>
    JSON.parse(readFileSync(path.join(seedDir, name), "utf8"));
  return {
    company: CompanySchema.parse(read("company.json")),
    suppliers: z.array(SupplierSchema).parse(read("suppliers.json")),
  };
}

/**
 * Opens (creating if needed) the store at `databasePath`; a new database is
 * seeded with the company and its suppliers first.
 */
export function openSeededStore(databasePath: string, seed: Seed): Store {
  mkdirSync(path.dirname(databasePath), { recursive: true });
  const store = openStore(databasePath);
  if (!store.getCompany(seed.company.id)) seedStore(store, seed);
  return store;
}

function seedStore(store: Store, seed: Seed): void {
  store.saveCompany(seed.company);
  store.saveSuppliers(seed.company.id, seed.suppliers);
}

/**
 * Clears the database, seeds the company and its suppliers, and refills the
 * inbox with every sample PDF (dev and holdout). Other files in the inbox are
 * left alone.
 */
export function resetDemo(config: Config): { inboxFiles: number } {
  for (const suffix of ["", "-wal", "-shm", "-journal"]) {
    rmSync(config.databasePath + suffix, { force: true });
  }
  mkdirSync(path.dirname(config.databasePath), { recursive: true });
  const store = openStore(config.databasePath);
  try {
    seedStore(store, loadSeed(config.seedDir));
  } finally {
    store.close();
  }

  mkdirSync(config.inboxDir, { recursive: true });
  for (const name of listInboxPdfs(config.inboxDir)) rmSync(path.join(config.inboxDir, name));
  const copied = new Set<string>();
  for (const set of SAMPLE_SETS) {
    const dir = path.join(config.samplesDir, set);
    for (const name of listInboxPdfs(dir)) {
      if (copied.has(name)) throw new Error(`Sample ${name} exists in more than one set`);
      copyFileSync(path.join(dir, name), path.join(config.inboxDir, name));
      copied.add(name);
    }
  }
  return { inboxFiles: copied.size };
}

/**
 * Runs the pipeline over the configured inbox for the seeded company. A new
 * database is seeded first.
 */
export async function runPipelineCommand(
  config: Config,
  extractor: Extractor,
): Promise<PipelineSummary> {
  if (!existsSync(config.inboxDir)) {
    throw new Error(`No inbox folder at ${config.inboxDir}; run \`pnpm run reset\` to fill it.`);
  }
  const seed = loadSeed(config.seedDir);
  const store = openSeededStore(config.databasePath, seed);
  try {
    return await runPipeline({
      store,
      extractor,
      companyId: seed.company.id,
      inboxDir: config.inboxDir,
    });
  } finally {
    store.close();
  }
}
