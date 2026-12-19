import { z } from "zod";
import { FlagSchema } from "./flags.ts";

/** Money in integer cents (e.g. 12.34 EUR is 1234). */
export const CentsSchema = z.int();

/** A calendar date as a `YYYY-MM-DD` string. */
export const IsoDateSchema = z.iso.date();

/** A VAT rate as a whole percentage (e.g. 21). */
export const VatRateSchema = z.int().min(0).max(100);

export const LineItemSchema = z.object({
  description: z.string(),
  quantity: z.number(),
  unitPrice: CentsSchema,
  net: CentsSchema,
  vatRate: VatRateSchema,
  vatAmount: CentsSchema,
  /**
   * `true` when the document showed no VAT amount for the line and
   * `vatAmount` was computed in code as net × rate; absent when it was read.
   * The rules don't check a computed amount against net × rate, since it
   * can't disagree with it. Editing the line should recompute the amount or
   * drop the marker.
   */
  vatAmountComputed: z.literal(true).optional(),
});
export type LineItem = z.infer<typeof LineItemSchema>;

/**
 * The normalized fields of an invoice, as read from the document: money in
 * cents, dates as `YYYY-MM-DD`. A field the document doesn't show is `null`;
 * the validation rules decide whether that is a problem.
 */
export const InvoiceFieldsSchema = z.object({
  supplierName: z.string().nullable(),
  supplierVatNumber: z.string().nullable(),
  buyerName: z.string().nullable(),
  buyerVatNumber: z.string().nullable(),
  invoiceNumber: z.string().nullable(),
  issueDate: IsoDateSchema.nullable(),
  dueDate: IsoDateSchema.nullable(),
  currency: z.string().nullable(),
  lineItems: z.array(LineItemSchema),
  netTotal: CentsSchema.nullable(),
  vatTotal: CentsSchema.nullable(),
  grossTotal: CentsSchema.nullable(),
});
export type InvoiceFields = z.infer<typeof InvoiceFieldsSchema>;

/**
 * Where an invoice stands. The spec's final statuses are `posted`, `flagged`
 * and `rejected`. `ready` is interim: an invoice without flags waits there
 * until posting exists (ticket 08), which posts it instead.
 */
export const InvoiceStatusSchema = z.enum(["ready", "posted", "flagged", "rejected"]);
export type InvoiceStatus = z.infer<typeof InvoiceStatusSchema>;

/** A stored invoice. */
export const InvoiceSchema = z.object({
  id: z.string(),
  companyId: z.string(),
  fileName: z.string(),
  /** SHA-256 of the PDF bytes, hex. */
  sha256: z.string(),
  /** The normalized fields; `null` when extraction failed. */
  fields: InvoiceFieldsSchema.nullable(),
  status: InvoiceStatusSchema,
  flags: z.array(FlagSchema),
  /** When the pipeline stored it, as an ISO 8601 timestamp. */
  createdAt: z.iso.datetime(),
});
export type Invoice = z.infer<typeof InvoiceSchema>;
