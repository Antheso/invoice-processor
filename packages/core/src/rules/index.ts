import type { Company, Supplier } from "../company.ts";
import type { Flag } from "../flags.ts";
import type { Invoice, InvoiceFields } from "../invoice.ts";
import { duplicate } from "./duplicate.ts";
import { missingRequiredField } from "./missing-required-field.ts";
import { invalidVatFormat, missingVatNumber, unknownSupplier } from "./supplier-vat.ts";
import { totalsMismatch } from "./totals-mismatch.ts";
import { wrongBuyer } from "./wrong-buyer.ts";

export { normalizeInvoiceNumber } from "./duplicate.ts";
export { normalizeVatNumber } from "./vat-number.ts";

/** What a rule may look at besides the invoice itself. */
export type RuleContext = {
  company: Company;
  suppliers: readonly Supplier[];
  /** The company's other invoices (never the one being checked). */
  existingInvoices: readonly Invoice[];
};

/**
 * A validation rule: a pure function of the invoice fields and the context.
 * It returns the flags it raises (usually zero or one).
 */
export type Rule = (fields: InvoiceFields, context: RuleContext) => Flag[];

/** Every rule, in the order their flags are reported: hard ones first, then soft ones. */
export const rules: readonly Rule[] = [
  missingRequiredField,
  totalsMismatch,
  duplicate,
  wrongBuyer,
  missingVatNumber,
  invalidVatFormat,
  unknownSupplier,
];

/** Runs the rules over an extracted invoice and collects their flags. */
export function runRules(
  fields: InvoiceFields,
  context: RuleContext,
  ruleSet: readonly Rule[] = rules,
): Flag[] {
  return ruleSet.flatMap((rule) => rule(fields, context));
}
