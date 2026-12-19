/**
 * The shapes the HTTP API sends to the review UI. They live in core so the
 * server and the web app share one definition; core still has no HTTP code.
 */
import { z } from "zod";
import { FlagCodeSchema, FlagSchema } from "./flags.ts";
import { CentsSchema, InvoiceStatusSchema } from "./invoice.ts";

/** One row of `GET /api/invoices`: a summary, without the extraction. */
export const InvoiceListItemSchema = z.object({
  id: z.string(),
  fileName: z.string(),
  supplierName: z.string().nullable(),
  invoiceNumber: z.string().nullable(),
  /** In cents; `null` when unknown (e.g. extraction failed). */
  grossTotal: CentsSchema.nullable(),
  status: InvoiceStatusSchema,
  flagCount: z.int(),
  flagCodes: z.array(FlagCodeSchema),
  createdAt: z.iso.datetime(),
});
export type InvoiceListItem = z.infer<typeof InvoiceListItemSchema>;

export const InvoiceListResponseSchema = z.object({ invoices: z.array(InvoiceListItemSchema) });
export type InvoiceListResponse = z.infer<typeof InvoiceListResponseSchema>;

/** The query of `GET /api/invoices`. */
export const InvoiceListQuerySchema = z.object({ status: InvoiceStatusSchema.optional() });

/** The body of `POST /api/pipeline/run`: the pipeline's summary of the run. */
export const PipelineRunResponseSchema = z.object({
  processed: z.array(
    z.object({
      fileName: z.string(),
      invoiceId: z.string(),
      status: InvoiceStatusSchema,
      flags: z.array(FlagSchema),
    }),
  ),
  skipped: z.array(
    z.object({ fileName: z.string(), reason: z.enum(["already_processed", "unreadable"]) }),
  ),
});
export type PipelineRunResponse = z.infer<typeof PipelineRunResponseSchema>;

/** An error body from the API. */
export const ApiErrorSchema = z.object({ error: z.string() });
export type ApiError = z.infer<typeof ApiErrorSchema>;
