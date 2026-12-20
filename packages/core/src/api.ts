/**
 * The shapes the HTTP API sends to the review UI. They live in core so the
 * server and the web app share one definition; core still has no HTTP code.
 */
import { z } from "zod";
import { StoredExtractionSchema } from "./extraction/extractor.ts";
import { FlagCodeSchema } from "./flags.ts";
import {
  CentsSchema,
  InvoiceFieldsSchema,
  InvoiceSchema,
  InvoiceStatusSchema,
  LineItemSchema,
} from "./invoice.ts";
import { ReviewEventSchema } from "./review.ts";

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

/**
 * `GET /api/invoices/:id`, and the answer to approving or rejecting it: the
 * invoice (fields with line items, status, flags with reasons), its original
 * extraction and its review history, oldest first.
 */
export const InvoiceDetailSchema = InvoiceSchema.extend({
  extraction: StoredExtractionSchema,
  history: z.array(ReviewEventSchema),
});
export type InvoiceDetail = z.infer<typeof InvoiceDetailSchema>;

/** A reason given by a reviewer: trimmed, and blank counts as none. */
const ReasonSchema = z
  .string()
  .trim()
  .transform((reason) => (reason === "" ? undefined : reason));

/**
 * The body of `POST /api/invoices/:id/approve`. `overrideReason` is required
 * when the invoice has soft flags.
 */
export const ApproveBodySchema = z.object({ overrideReason: ReasonSchema.optional() });
export type ApproveBody = z.input<typeof ApproveBodySchema>;

/** The body of `POST /api/invoices/:id/reject`. */
export const RejectBodySchema = z.object({
  reason: z.string().trim().min(1, "A reason is required to reject an invoice."),
});
export type RejectBody = z.input<typeof RejectBodySchema>;

/**
 * The body of `PATCH /api/invoices/:id`: every field of the invoice as the
 * reviewer wants it, header and line items, in the stored units (money in
 * integer cents, dates `YYYY-MM-DD`, VAT whole percentages). Lines carry no
 * computed-VAT marker: the server keeps it on lines left untouched.
 */
export const EditFieldsBodySchema = InvoiceFieldsSchema.extend({
  lineItems: z.array(LineItemSchema.omit({ vatAmountComputed: true })),
});
export type EditFieldsBody = z.input<typeof EditFieldsBodySchema>;

/**
 * An error body from the API. `POST /api/pipeline/run` answers with a
 * `PipelineSummary` (see `pipeline/summary.ts`).
 */
export const ApiErrorBodySchema = z.object({ error: z.string() });
export type ApiErrorBody = z.infer<typeof ApiErrorBodySchema>;
