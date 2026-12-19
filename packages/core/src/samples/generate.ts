import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { buildInvoices, toExpected } from "./build.ts";
import { company, invoiceSpecs, SEED, suppliers } from "./data.ts";
import { ExpectedInvoiceSchema, type SampleSet } from "./expected.ts";
import { CompanySchema, SupplierSchema } from "../company.ts";
import { createRandom } from "./random.ts";
import { renderInvoice } from "./render.ts";

/** Where the generator writes, relative to the repository root. */
export const samplePaths = {
  pdfDir: (set: SampleSet) => `data/samples/${set}`,
  company: "data/seed/company.json",
  suppliers: "data/seed/suppliers.json",
  expected: (set: SampleSet) => `evals/expected/${set}.json`,
};

const sets: SampleSet[] = ["dev", "holdout"];

const json = (value: unknown) => Buffer.from(`${JSON.stringify(value, null, 2)}\n`);

/**
 * Generates the whole sample set in memory: the PDFs, the seeded company and
 * suppliers, and the expected values per set. Keyed by repo-relative path.
 */
export async function generateSamples(): Promise<Map<string, Buffer>> {
  const invoices = buildInvoices(invoiceSpecs, createRandom(SEED));
  const files = new Map<string, Buffer>();
  for (const invoice of invoices) {
    const { set, file } = invoice.spec;
    files.set(`${samplePaths.pdfDir(set)}/${file}`, await renderInvoice(invoice));
  }
  files.set(samplePaths.company, json(CompanySchema.parse(company)));
  files.set(samplePaths.suppliers, json(SupplierSchema.array().parse(suppliers)));
  for (const set of sets) {
    const expected = invoices.filter((i) => i.spec.set === set).map(toExpected);
    ExpectedInvoiceSchema.array().parse(expected);
    files.set(samplePaths.expected(set), json(expected));
  }
  return files;
}

/** Regenerates the sample set under `rootDir`, replacing the previous output. */
export async function writeSamples(rootDir: string): Promise<string[]> {
  const files = await generateSamples();
  for (const set of sets) {
    await rm(path.join(rootDir, samplePaths.pdfDir(set)), { recursive: true, force: true });
  }
  for (const [relative, bytes] of files) {
    const target = path.join(rootDir, relative);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, bytes);
  }
  return [...files.keys()];
}
