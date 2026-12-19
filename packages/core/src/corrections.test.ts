import { describe, expect, it } from "vitest";
import type { EditFieldsBody } from "./api.ts";
import { correctInvoice } from "./corrections.ts";
import type { Invoice, InvoiceFields } from "./invoice.ts";
import { company, invoice as fields, stored, supplier } from "./rules/test-fixtures.ts";

const at = "2026-02-01T09:00:00.000Z";

/** The edit body for these fields: the lines without the computed-VAT marker. */
function editOf(base: InvoiceFields): EditFieldsBody {
  return {
    ...base,
    lineItems: base.lineItems.map((line) => {
      const edited = { ...line };
      delete edited.vatAmountComputed;
      return edited;
    }),
  };
}

function flaggedInvoice(overrides: Partial<Invoice> = {}): Invoice {
  return stored(fields, { id: "invoice-1", status: "flagged", flags: [], ...overrides });
}

const context = (invoices: Invoice[]) => ({ company, suppliers: [supplier], invoices });

describe("correctInvoice", () => {
  it("records one correction per changed field, old and new, and nothing else", () => {
    const invoice = flaggedInvoice();
    const edit = editOf(fields);
    edit.grossTotal = 14600;
    edit.lineItems[1]!.net = 2000;

    const result = correctInvoice(invoice, edit, context([invoice]), at);

    expect(result.event).toEqual({
      type: "corrected",
      changes: [
        { field: "lineItems[1].net", oldValue: 1990, newValue: 2000 },
        { field: "grossTotal", oldValue: 14508, newValue: 14600 },
      ],
      at,
    });
    expect(result.fields.grossTotal).toBe(14600);
  });

  it("normalizes text like the extraction does, so a cosmetic edit is no correction", () => {
    const invoice = flaggedInvoice();
    const edit = editOf(fields);
    edit.supplierVatNumber = " lt 123456715 ";
    edit.invoiceNumber = "  INV-1 ";
    edit.dueDate = null;

    const result = correctInvoice(invoice, edit, context([invoice]), at);

    expect(result.fields.supplierVatNumber).toBe("LT123456715");
    expect(result.event?.changes).toEqual([
      { field: "dueDate", oldValue: "2026-02-15", newValue: null },
    ]);
  });

  it("returns no event when nothing changed", () => {
    const invoice = flaggedInvoice();
    expect(correctInvoice(invoice, editOf(fields), context([invoice]), at).event).toBeNull();
  });

  it("keeps the computed-VAT marker on untouched lines only", () => {
    const computed = fields.lineItems.map((line) => ({
      ...line,
      vatAmountComputed: true as const,
    }));
    const invoice = flaggedInvoice({ fields: { ...fields, lineItems: computed } });
    const edit = editOf(invoice.fields!);
    edit.lineItems[0]!.description = "Office chairs";

    const result = correctInvoice(invoice, edit, context([invoice]), at);

    expect(result.fields.lineItems[0]!.vatAmountComputed).toBeUndefined();
    expect(result.fields.lineItems[1]!.vatAmountComputed).toBe(true);
  });

  it("replaces the flags with a fresh run of the rules, extraction and posting flags dropped", () => {
    const invoice = flaggedInvoice({
      fields: null,
      flags: [
        { code: "extraction_failed", severity: "hard", reason: "API error" },
        { code: "posting_failed", severity: "hard", reason: "ERP down" },
      ],
    });
    const edit = editOf(fields);
    edit.vatTotal = 2600;

    const result = correctInvoice(invoice, edit, context([invoice]), at);

    expect(result.flags.map((flag) => flag.code)).toEqual(["totals_mismatch"]);
    // With no fields before, every field counts as corrected from null.
    expect(result.event?.changes).toContainEqual({
      field: "grossTotal",
      oldValue: null,
      newValue: 14508,
    });
  });

  it("checks for duplicates among the invoices stored before it, not itself or later ones", () => {
    const earlier = stored({ ...fields, invoiceNumber: "INV-0" }, { id: "earlier" });
    const invoice = flaggedInvoice();
    const later = stored({ ...fields, invoiceNumber: "INV-2" }, { id: "later" });
    const invoices = [earlier, invoice, later];

    const asIs = correctInvoice(invoice, editOf(fields), context(invoices), at);
    const toEarlier = correctInvoice(
      invoice,
      { ...editOf(fields), invoiceNumber: "INV-0" },
      context(invoices),
      at,
    );
    const toLater = correctInvoice(
      invoice,
      { ...editOf(fields), invoiceNumber: "INV-2" },
      context(invoices),
      at,
    );

    expect(asIs.flags).toEqual([]);
    expect(toEarlier.flags.map((flag) => flag.code)).toEqual(["duplicate"]);
    expect(toLater.flags).toEqual([]);
  });
});
