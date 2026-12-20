import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
import { toIsoDate } from "../dates.ts";
import { isWholePercentage } from "../money.ts";

/**
 * The schema Claude's structured output must match: the invoice as the model
 * reads it, with money as decimals in the invoice currency. It is sent to the API as the output
 * format and the reply is validated against it; only then is it converted once
 * into `InvoiceFields` (see `normalize.ts`).
 *
 * The descriptions become part of the JSON schema the model sees, so they are
 * part of the prompt: bump `PROMPT_VERSION` when you change them.
 */

/** Largest amount accepted; keeps cents within safe integers. */
const MAX_AMOUNT = 1_000_000_000_000;

const Amount = z.number().refine((n) => Math.abs(n) <= MAX_AMOUNT, "amount is out of range");

const Text = z.string().nullable();

const RawDate = z
  .string()
  .nullable()
  // Asks for YYYY-MM-DD; also tolerates other year-first separators, which
  // normalization converts. Day-first dates are rejected as ambiguous.
  .refine((s) => s === null || toIsoDate(s) !== null, "not a YYYY-MM-DD date")
  .describe("Calendar date as YYYY-MM-DD, or null if not shown.");

export const RawLineItemSchema = z.object({
  description: z.string().describe("The line's description, as written."),
  quantity: z.number().describe("Quantity as a decimal number."),
  unitPrice: Amount.describe("Unit price excluding VAT (decimal)."),
  net: Amount.describe("Line amount excluding VAT (decimal)."),
  vatRate: z
    .number()
    .refine(isWholePercentage, "VAT rate must be a whole percentage 0-100")
    .describe("VAT rate as a percentage number, e.g. 21 for 21 %."),
  vatAmount: Amount.nullable().describe(
    "VAT amount of the line (decimal), or null if the row does not show one.",
  ),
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
  netTotal: Amount.nullable().describe("Total excluding VAT."),
  vatTotal: Amount.nullable().describe("Total VAT."),
  grossTotal: Amount.nullable().describe("Total including VAT."),
});
export type RawExtraction = z.infer<typeof RawExtractionSchema>;

/**
 * The JSON schema both extractors constrain the model's reply to. Derived
 * with the Claude SDK's helper, which keeps to what the Claude API accepts;
 * Ollama takes the same schema, so both models get identical constraints.
 */
export const RAW_EXTRACTION_JSON_SCHEMA = zodOutputFormat(RawExtractionSchema).schema;
