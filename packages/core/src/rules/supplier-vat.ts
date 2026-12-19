import type { Rule } from "./index.ts";
import { normalizeVatNumber } from "./vat-number.ts";

/** Digits allowed after each known country prefix. */
const DIGIT_COUNTS: Record<string, readonly number[]> = {
  LT: [9, 12],
  LV: [11],
  PL: [10],
};

/** Soft: supplier VAT number missing. */
export const missingVatNumber: Rule = (fields) => {
  if (normalizeVatNumber(fields.supplierVatNumber) !== null) return [];
  return [
    {
      code: "missing_vat_number",
      severity: "soft",
      reason: "The invoice shows no supplier VAT number.",
    },
  ];
};

/** Why the VAT number doesn't match its country prefix's format, or null if it does. */
function formatProblem(vat: string): string | null {
  const prefix = vat.slice(0, 2);
  const counts = DIGIT_COUNTS[prefix];
  if (!counts) return `${vat} doesn't start with LT, LV or PL.`;
  const digits = vat.slice(2);
  const allDigits = /^\d+$/.test(digits);
  if (allDigits && counts.includes(digits.length)) return null;
  const needs = `${prefix} needs ${counts.join(" or ")} digits`;
  return allDigits
    ? `${needs}; ${vat} has ${digits.length}.`
    : `${needs}; ${vat} has other characters.`;
}

/**
 * Soft: the supplier VAT number doesn't match the format for its country
 * prefix: LT 9 or 12 digits, LV 11, PL 10. A number without one of these
 * prefixes is flagged too, since its format can't be checked. Format only;
 * no VIES lookup. A missing number is left to `missing_vat_number`.
 */
export const invalidVatFormat: Rule = (fields) => {
  const vat = normalizeVatNumber(fields.supplierVatNumber);
  const problem = vat === null ? null : formatProblem(vat);
  if (problem === null) return [];
  return [
    {
      code: "invalid_vat_format",
      severity: "soft",
      reason: `Supplier VAT number format is invalid: ${problem}`,
    },
  ];
};

/**
 * Soft: no supplier of this company has exactly this VAT number (after
 * removing whitespace and ignoring case). A missing VAT number can't match
 * any supplier, so it raises this flag too.
 */
export const unknownSupplier: Rule = (fields, { company, suppliers }) => {
  const vat = normalizeVatNumber(fields.supplierVatNumber);
  const known = suppliers.some(
    (supplier) =>
      supplier.companyId === company.id && normalizeVatNumber(supplier.vatNumber) === vat,
  );
  if (vat !== null && known) return [];
  return [
    {
      code: "unknown_supplier",
      severity: "soft",
      reason:
        vat === null
          ? "No supplier VAT number to match against the supplier list."
          : `No supplier with VAT number ${vat} in the supplier list.`,
    },
  ];
};
