import type { Flag } from "../flags.ts";
import type { InvoiceFields } from "../invoice.ts";

/** What produced an extraction; stored with it for the audit trail. */
export type ExtractionMetadata = {
  model: string;
  promptVersion: string;
  /** When the extraction finished, as an ISO 8601 timestamp. */
  timestamp: string;
};

export type ExtractionSuccess = {
  ok: true;
  /** The normalized fields: money in cents, dates as `YYYY-MM-DD`. */
  fields: InvoiceFields;
  /** The model's validated output exactly as returned (JSON text). */
  rawOutput: string;
  metadata: ExtractionMetadata;
};

export type ExtractionFailure = {
  ok: false;
  /** A hard `extraction_invalid` or `extraction_failed` flag. */
  flag: Flag;
  /** The last output the model returned, if any (for the audit trail). */
  rawOutput: string | null;
  metadata: ExtractionMetadata;
};

export type ExtractionResult = ExtractionSuccess | ExtractionFailure;

/**
 * Turns an invoice PDF into invoice fields. It receives only the PDF bytes:
 * no file name, no expected values, nothing else (see "Keeping the evals
 * honest" in the spec). It never throws for a bad document or an API error;
 * those come back as a failure with a hard flag.
 */
export interface Extractor {
  extract(pdf: Uint8Array): Promise<ExtractionResult>;
}
