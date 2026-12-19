import { z } from "zod";
import { FlagCodeSchema } from "../flags.ts";
import { InvoiceFieldsSchema } from "../invoice.ts";

export const SampleSetSchema = z.enum(["dev", "holdout"]);
export type SampleSet = z.infer<typeof SampleSetSchema>;

/**
 * Ground truth for one sample invoice: the fields as printed on the PDF and
 * the flags the validation rules should raise for it.
 */
export const ExpectedInvoiceSchema = z.object({
  file: z.string().regex(/^inv-\d{3}\.pdf$/),
  set: SampleSetSchema,
  fields: InvoiceFieldsSchema,
  expectedFlags: z.array(FlagCodeSchema),
});
export type ExpectedInvoice = z.infer<typeof ExpectedInvoiceSchema>;
