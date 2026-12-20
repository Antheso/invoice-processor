/**
 * The invoice fields as the review UI names and formats them: one list for
 * the read-only view, the edit form and the review history.
 */
import {
  formatEuros,
  type Correction,
  type EditFieldsBody,
  type InvoiceFields,
} from "@invoice-processor/core";

/**
 * How a field is shown and entered: `money` is cents shown as euros, `date`
 * is `YYYY-MM-DD`, `rate` a whole percentage.
 */
export type FieldKind = "text" | "date" | "money" | "number" | "rate";

type HeaderKey = Exclude<keyof InvoiceFields, "lineItems">;

export const HEADER_FIELDS = [
  { key: "supplierName", label: "Supplier", kind: "text" },
  { key: "supplierVatNumber", label: "Supplier VAT number", kind: "text" },
  { key: "buyerName", label: "Buyer", kind: "text" },
  { key: "buyerVatNumber", label: "Buyer VAT number", kind: "text" },
  { key: "invoiceNumber", label: "Invoice number", kind: "text" },
  { key: "issueDate", label: "Issue date", kind: "date" },
  { key: "dueDate", label: "Due date", kind: "date" },
  { key: "currency", label: "Currency", kind: "text" },
  { key: "netTotal", label: "Net total", kind: "money" },
  { key: "vatTotal", label: "VAT total", kind: "money" },
  { key: "grossTotal", label: "Gross total", kind: "money" },
] as const satisfies ReadonlyArray<{ key: HeaderKey; label: string; kind: FieldKind }>;

export const LINE_FIELDS = [
  { key: "description", label: "Description", kind: "text" },
  { key: "quantity", label: "Qty", kind: "number" },
  { key: "unitPrice", label: "Unit price", kind: "money" },
  { key: "net", label: "Net", kind: "money" },
  { key: "vatRate", label: "VAT %", kind: "rate" },
  { key: "vatAmount", label: "VAT", kind: "money" },
] as const satisfies ReadonlyArray<{
  key: keyof EditFieldsBody["lineItems"][number];
  label: string;
  kind: FieldKind;
}>;

const MONEY_KEYS = new Set<string>(
  [...HEADER_FIELDS, ...LINE_FIELDS].filter((f) => f.kind === "money").map((f) => f.key),
);
const LABELS = new Map<string, string>(
  [...HEADER_FIELDS, ...LINE_FIELDS].map((field) => [field.key, field.label]),
);

function formatValue(key: string, value: Correction["oldValue"]): string {
  if (value === null) return "missing";
  if (typeof value === "number" && MONEY_KEYS.has(key)) return formatEuros(value);
  if (typeof value === "object") return "a line";
  return String(value);
}

/** A correction for people: "Gross total: 120.00 € → 121.00 €", "Line 2 VAT: …". */
export function describeCorrection(correction: Correction): string {
  const line = /^lineItems\[(\d+)\](?:\.(\w+))?$/.exec(correction.field);
  const prefix = line ? `Line ${Number(line[1]) + 1} ` : "";
  const key = line ? line[2] : correction.field;
  if (key === undefined) return `${prefix}${correction.oldValue === null ? "added" : "removed"}`;
  const { oldValue, newValue } = correction;
  return `${prefix}${LABELS.get(key) ?? key}: ${formatValue(key, oldValue)} → ${formatValue(key, newValue)}`;
}
