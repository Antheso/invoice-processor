import { z } from "zod";

/** The validation flag codes from the spec's "Validation rules" table. */
export const FlagCodeSchema = z.enum([
  "extraction_failed",
  "extraction_invalid",
  "missing_required_field",
  "totals_mismatch",
  "duplicate",
  "wrong_buyer",
  "posting_failed",
  "missing_vat_number",
  "invalid_vat_format",
  "unknown_supplier",
]);
export type FlagCode = z.infer<typeof FlagCodeSchema>;

export const FlagSeveritySchema = z.enum(["hard", "soft"]);
export type FlagSeverity = z.infer<typeof FlagSeveritySchema>;

/** A flag raised on an invoice: a code, its severity and a reason for humans. */
export const FlagSchema = z.object({
  code: FlagCodeSchema,
  severity: FlagSeveritySchema,
  reason: z.string(),
});
export type Flag = z.infer<typeof FlagSchema>;
