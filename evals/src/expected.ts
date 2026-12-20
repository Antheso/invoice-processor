/**
 * Loads the expected values. Only the eval's scoring step calls it, after
 * every extraction has finished (see `run-eval.ts`).
 */
import {
  ExpectedInvoiceSchema,
  SampleSetSchema,
  type ExpectedInvoice,
} from "@invoice-processor/core";
import { readFileSync } from "node:fs";
import path from "node:path";

/** The dev and holdout expected values from `<expectedDir>/{dev,holdout}.json`. */
export function loadExpected(expectedDir: string): ExpectedInvoice[] {
  return SampleSetSchema.options.flatMap((set) => {
    const invoices = ExpectedInvoiceSchema.array().parse(
      JSON.parse(readFileSync(path.join(expectedDir, `${set}.json`), "utf8")),
    );
    for (const invoice of invoices) {
      if (invoice.set !== set)
        throw new Error(`${set}.json lists ${invoice.file} as ${invoice.set}`);
    }
    return invoices;
  });
}
