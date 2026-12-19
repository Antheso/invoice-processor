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
