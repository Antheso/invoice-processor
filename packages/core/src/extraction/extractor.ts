import { z } from "zod";
import { FlagSchema } from "../flags.ts";
import { InvoiceFieldsSchema } from "../invoice.ts";

/** What produced an extraction; stored with it for the audit trail. */
export const ExtractionMetadataSchema = z.object({
  model: z.string(),
  promptVersion: z.string(),
  /** When the extraction finished, as an ISO 8601 timestamp. */
  timestamp: z.iso.datetime(),
});
export type ExtractionMetadata = z.infer<typeof ExtractionMetadataSchema>;

/** The original extraction of an invoice, as the extractor returned it; never overwritten. */
export const StoredExtractionSchema = z.object({
  rawOutput: z.string().nullable(),
  metadata: ExtractionMetadataSchema,
});
export type StoredExtraction = z.infer<typeof StoredExtractionSchema>;

export const ExtractionSuccessSchema = z.object({
  ok: z.literal(true),
  /** The normalized fields: money in cents, dates as `YYYY-MM-DD`. */
  fields: InvoiceFieldsSchema,
  /** The model's validated output exactly as returned (JSON text). */
  rawOutput: z.string(),
  metadata: ExtractionMetadataSchema,
});
export type ExtractionSuccess = z.infer<typeof ExtractionSuccessSchema>;

export const ExtractionFailureSchema = z.object({
  ok: z.literal(false),
  /** A hard `extraction_invalid` or `extraction_failed` flag. */
  flag: FlagSchema,
  /** The last output the model returned, if any (for the audit trail). */
  rawOutput: z.string().nullable(),
  metadata: ExtractionMetadataSchema,
});
export type ExtractionFailure = z.infer<typeof ExtractionFailureSchema>;

export const ExtractionResultSchema = z.discriminatedUnion("ok", [
  ExtractionSuccessSchema,
  ExtractionFailureSchema,
]);
export type ExtractionResult = z.infer<typeof ExtractionResultSchema>;

/**
 * Turns an invoice PDF into invoice fields. It receives only the PDF bytes:
 * no file name, no expected values, nothing else (see "Keeping the evals
 * honest" in the spec). It never throws for a bad document or an API error;
 * those come back as a failure with a hard flag.
 */
export interface Extractor {
  extract(pdf: Uint8Array): Promise<ExtractionResult>;
}

/** An extractor and the model it runs, for logs (e.g. `ollama/qwen3-vl:8b`). */
export type NamedExtractor = Extractor & { readonly model: string };
