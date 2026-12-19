import { z } from "zod";
import { isWholePercentage, toIsoDate } from "./normalize.ts";

/**
 * The schema Claude's structured output must match: the invoice as the model
 * reads it, with money as decimal euros. It is sent to the API as the output
 * format and the reply is validated against it; only then is it converted once
 * into `InvoiceFields` (see `normalize.ts`).
 *
 * The descriptions become part of the JSON schema the model sees, so they are
 * part of the prompt: bump `PROMPT_VERSION` when you change them.
 */

/** Largest amount accepted, in euros; keeps cents within safe integers. */
const MAX_AMOUNT = 1_000_000_000_000;

const Amount = z.number().refine((n) => Math.abs(n) <= MAX_AMOUNT, "amount is out of range");

const Text = z.string().nullable();

const RawDate = z
  .string()
  .nullable()
  .refine((s) => s === null || toIsoDate(s) !== null, "not a YYYY-MM-DD date")
  .describe("Calendar date as YYYY-MM-DD, or null if not shown.");

export const RawLineItemSchema = z.object({
  description: z.string().describe("The line's description, as written."),
  quantity: z.number().describe("Quantity as a decimal number."),
  unitPrice: Amount.describe("Unit price excluding VAT, in euros (decimal)."),
  net: Amount.describe("Line amount excluding VAT, in euros (decimal)."),
  vatRate: z
    .number()
    .refine(isWholePercentage, "VAT rate must be a whole percentage 0-100")
    .describe("VAT rate as a percentage number, e.g. 21 for 21 %."),
  vatAmount: Amount.describe("VAT amount of the line, in euros (decimal)."),
});
export type RawLineItem = z.infer<typeof RawLineItemSchema>;

export const RawExtractionSchema = z.object({
  supplierName: Text.describe("Legal name of the seller / supplier."),
  supplierVatNumber: Text.describe("Supplier's VAT number, as printed."),
  buyerName: Text.describe("Legal name of the buyer / customer."),
  buyerVatNumber: Text.describe("Buyer's VAT number, as printed."),
  invoiceNumber: Text.describe("Invoice number, including any series prefix, as printed."),
  issueDate: RawDate,
  dueDate: RawDate,
  currency: Text.describe("ISO 4217 currency code, e.g. EUR."),
  lineItems: z.array(RawLineItemSchema).describe("Every line item, in document order."),
  netTotal: Amount.nullable().describe("Total excluding VAT, in euros."),
  vatTotal: Amount.nullable().describe("Total VAT, in euros."),
  grossTotal: Amount.nullable().describe("Total including VAT, in euros."),
});
export type RawExtraction = z.infer<typeof RawExtractionSchema>;
