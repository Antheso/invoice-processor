import type { InvoiceFields } from "../invoice.ts";
import type { Rule } from "./index.ts";

const REQUIRED: ReadonlyArray<[keyof InvoiceFields, string]> = [
  ["invoiceNumber", "invoice number"],
  ["issueDate", "issue date"],
  ["supplierName", "supplier name"],
  ["buyerVatNumber", "buyer VAT number"],
  ["grossTotal", "gross total"],
];

function isMissing(value: unknown): boolean {
  return value === null || value === undefined || (typeof value === "string" && !value.trim());
}

/** Hard: invoice number, issue date, supplier name, buyer VAT number or gross total missing. */
export const missingRequiredField: Rule = (fields) => {
  const missing = REQUIRED.filter(([key]) => isMissing(fields[key])).map(([, label]) => label);
  if (missing.length === 0) return [];
  return [
    { code: "missing_required_field", severity: "hard", reason: `Missing ${missing.join(", ")}.` },
  ];
};
