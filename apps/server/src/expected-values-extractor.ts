/**
 * A stub `Extractor` for the end-to-end test only: it answers every sample
 * PDF with the sample's expected fields, so the test needs no API key and
 * runs the same every time. The server uses it only with
 * `EXTRACTOR=expected-values`, which only the Playwright config sets.
 *
 * It reads the expected values on purpose, like the rules' expected-flags
 * test: it stands in for extraction to test the rest of the app, and lives
 * outside the extraction code (`packages/core/src/extraction/`) and the eval.
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  ExpectedInvoiceSchema,
  SampleSetSchema,
  type ExtractionResult,
  type Extractor,
  type InvoiceFields,
} from "@invoice-processor/core";
import { listInboxPdfs } from "@invoice-processor/core/pipeline";

export const EXPECTED_VALUES_MODEL = "expected-values-stub";

const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

export function createExpectedValuesExtractor(dirs: {
  /** Holds the `dev` and `holdout` sample PDFs. */
  samplesDir: string;
  /** Holds `dev.json` and `holdout.json`. */
  expectedDir: string;
}): Extractor {
  // Keyed by the PDF's hash: like a real extractor, it sees only the bytes.
  const fieldsByHash = new Map<string, InvoiceFields>();
  for (const set of SampleSetSchema.options) {
    const expected = ExpectedInvoiceSchema.array().parse(
      JSON.parse(readFileSync(path.join(dirs.expectedDir, `${set}.json`), "utf8")),
    );
    const files = new Set(listInboxPdfs(path.join(dirs.samplesDir, set)));
    for (const invoice of expected) {
      if (!files.has(invoice.file)) throw new Error(`Missing sample PDF: ${set}/${invoice.file}`);
      const pdf = readFileSync(path.join(dirs.samplesDir, set, invoice.file));
      fieldsByHash.set(sha256(pdf), invoice.fields);
    }
  }

  return {
    async extract(pdf): Promise<ExtractionResult> {
      const metadata = {
        model: EXPECTED_VALUES_MODEL,
        promptVersion: "none",
        timestamp: new Date().toISOString(),
      };
      const fields = fieldsByHash.get(sha256(pdf));
      if (!fields) {
        return {
          ok: false,
          flag: {
            code: "extraction_failed",
            severity: "hard",
            reason: "The stub extractor only knows the sample invoices.",
          },
          rawOutput: null,
          metadata,
        };
      }
      return { ok: true, fields, rawOutput: JSON.stringify(fields), metadata };
    },
  };
}
