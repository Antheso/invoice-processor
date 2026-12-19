/**
 * A reviewer's correction of an invoice's fields: normalized like an
 * extraction, compared with the current fields, and checked again by every
 * rule. Pure, so the server only loads and stores.
 */
import { EditFieldsBodySchema, type EditFieldsBody } from "./api.ts";
import type { Company, Supplier } from "./company.ts";
import { cleanCode, cleanText } from "./extraction/normalize.ts";
import type { Flag } from "./flags.ts";
import { InvoiceFieldsSchema, type Invoice, type InvoiceFields, type LineItem } from "./invoice.ts";
import type { CorrectedEvent, Correction } from "./review.ts";
import { runRules } from "./rules/index.ts";

export type CorrectionContext = {
  company: Company;
  suppliers: readonly Supplier[];
  /** The company's invoices, oldest first (as the store lists them), this one included. */
  invoices: readonly Invoice[];
};

export type CorrectionResult = {
  fields: InvoiceFields;
  /** The rules' flags for the corrected fields: they replace the invoice's flags. */
  flags: Flag[];
  /** What changed, for the review history; `null` when nothing did. */
  event: CorrectedEvent | null;
};

type EditedLine = Omit<LineItem, "vatAmountComputed">;
/** The fields of a line a reviewer edits (all but the computed-VAT marker). */
const LINE_KEYS = EditFieldsBodySchema.shape.lineItems.element.keyof().options;

/** Fields with nothing filled in: what an invoice without extracted fields is corrected from. */
export const EMPTY_FIELDS: InvoiceFields = {
  supplierName: null,
  supplierVatNumber: null,
  buyerName: null,
  buyerVatNumber: null,
  invoiceNumber: null,
  issueDate: null,
  dueDate: null,
  currency: null,
  lineItems: [],
  netTotal: null,
  vatTotal: null,
  grossTotal: null,
};

const sameLine = (a: EditedLine, b: EditedLine) => LINE_KEYS.every((key) => a[key] === b[key]);

/**
 * The edit normalized the way the extraction is (text trimmed, VAT numbers
 * and currency without spaces and upper case). A line keeps the marker that
 * its VAT was computed only while it is left exactly as it was; an edited
 * line's VAT counts as entered by the reviewer, and is checked.
 */
function normalizeEdit(edit: EditFieldsBody, current: InvoiceFields): InvoiceFields {
  const body = EditFieldsBodySchema.parse(edit);
  return InvoiceFieldsSchema.parse({
    ...body,
    supplierName: cleanText(body.supplierName),
    supplierVatNumber: cleanCode(body.supplierVatNumber),
    buyerName: cleanText(body.buyerName),
    buyerVatNumber: cleanCode(body.buyerVatNumber),
    invoiceNumber: cleanText(body.invoiceNumber),
    currency: cleanCode(body.currency),
    lineItems: body.lineItems.map((edited, index) => {
      const line = { ...edited, description: cleanText(edited.description) ?? "" };
      const before = current.lineItems[index];
      return before?.vatAmountComputed && sameLine(before, line)
        ? { ...line, vatAmountComputed: true }
        : line;
    }),
  });
}

/** The changed fields, in schema order; lines compared position by position. */
function diff(before: InvoiceFields, after: InvoiceFields): Correction[] {
  const changes: Correction[] = [];
  for (const key of Object.keys(InvoiceFieldsSchema.shape) as Array<keyof InvoiceFields>) {
    if (key !== "lineItems") {
      if (before[key] !== after[key]) {
        changes.push({ field: key, oldValue: before[key], newValue: after[key] });
      }
      continue;
    }
    const count = Math.max(before.lineItems.length, after.lineItems.length);
    for (let index = 0; index < count; index++) {
      const old = before.lineItems[index];
      const now = after.lineItems[index];
      if (!old || !now) {
        changes.push({
          field: `lineItems[${index}]`,
          oldValue: old ?? null,
          newValue: now ?? null,
        });
        continue;
      }
      for (const lineKey of LINE_KEYS) {
        if (old[lineKey] !== now[lineKey]) {
          changes.push({
            field: `lineItems[${index}].${lineKey}`,
            oldValue: old[lineKey],
            newValue: now[lineKey],
          });
        }
      }
    }
  }
  return changes;
}

/**
 * Applies a reviewer's edit to an invoice and runs every rule on the result.
 * Like the pipeline, the duplicate check looks at the company's invoices
 * stored before this one (never the invoice itself). The new flags replace
 * the old ones whole: extraction flags go once there are fields
 * (`missing_required_field` says what is still missing), and
 * `posting_failed` goes too, since approving posts again.
 */
export function correctInvoice(
  invoice: Invoice,
  edit: EditFieldsBody,
  context: CorrectionContext,
  at: string,
): CorrectionResult {
  const current = invoice.fields ?? EMPTY_FIELDS;
  const fields = normalizeEdit(edit, current);
  const position = context.invoices.findIndex((other) => other.id === invoice.id);
  const existingInvoices = position === -1 ? context.invoices : context.invoices.slice(0, position);
  const flags = runRules(fields, {
    company: context.company,
    suppliers: context.suppliers,
    existingInvoices,
  });
  const changes = diff(current, fields);
  return {
    fields,
    flags,
    event: changes.length === 0 ? null : { type: "corrected", changes, at },
  };
}
