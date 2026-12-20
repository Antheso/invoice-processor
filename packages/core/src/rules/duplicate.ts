import type { InvoiceFields } from "../invoice.ts";
import type { Rule } from "./index.ts";
import { normalizeVatNumber } from "./vat-number.ts";

/** An invoice number as compared for duplicates: trimmed, upper case, no spaces or dashes. */
export function normalizeInvoiceNumber(invoiceNumber: string | null): string | null {
  const normalized = invoiceNumber
    ?.trim()
    .toUpperCase()
    .replace(/[\s-]+/g, "");
  return normalized ? normalized : null;
}

/** The duplicate key, or null when the supplier VAT number or invoice number is missing. */
function keyOf(fields: InvoiceFields): string | null {
  const vat = normalizeVatNumber(fields.supplierVatNumber);
  const number = normalizeInvoiceNumber(fields.invoiceNumber);
  return vat === null || number === null ? null : `${vat}\u0000${number}`;
}

/**
 * Hard: another invoice of the same company that isn't `rejected` has the same
 * normalized supplier VAT number and normalized invoice number. Without both
 * numbers there is nothing to compare, so no flag.
 */
export const duplicate: Rule = (fields, { company, existingInvoices }) => {
  const key = keyOf(fields);
  if (key === null) return [];
  const original = existingInvoices.find(
    (other) =>
      other.companyId === company.id &&
      other.status !== "rejected" &&
      other.fields !== null &&
      keyOf(other.fields) === key,
  );
  if (!original) return [];
  return [
    {
      code: "duplicate",
      severity: "hard",
      reason:
        `Same supplier VAT number (${normalizeVatNumber(fields.supplierVatNumber)}) and ` +
        `invoice number (${fields.invoiceNumber}) as ${original.fileName}.`,
    },
  ];
};
