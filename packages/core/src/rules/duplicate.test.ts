import { describe, expect, it } from "vitest";
import type { Invoice, InvoiceFields } from "../invoice.ts";
import { duplicate } from "./duplicate.ts";
import { context, invoice, stored } from "./test-fixtures.ts";

function check(fields: Partial<InvoiceFields>, existing: Invoice[]) {
  return duplicate({ ...invoice, ...fields }, { ...context, existingInvoices: existing });
}

const earlier = stored(invoice, { fileName: "inv-003.pdf" });

describe("duplicate", () => {
  it("raises no flag without an earlier invoice", () => {
    expect(check({}, [])).toEqual([]);
  });

  it("raises a hard flag for the same supplier VAT number and invoice number", () => {
    expect(check({}, [earlier])).toEqual([
      {
        code: "duplicate",
        severity: "hard",
        reason: "Same supplier VAT number (LT123456715) and invoice number (INV-1) as inv-003.pdf.",
      },
    ]);
  });

  it.each(["inv-1", " INV 1 ", "INV1", "i-n-v--1", "Inv - 1"])(
    "normalizes the invoice number %j (trim, upper case, no spaces or dashes)",
    (invoiceNumber) => {
      expect(check({ invoiceNumber }, [earlier])).toHaveLength(1);
    },
  );

  it("normalizes the supplier VAT number (case, spaces)", () => {
    expect(check({ supplierVatNumber: "lt 123 456 715" }, [earlier])).toHaveLength(1);
  });

  it("doesn't treat other characters as equal", () => {
    expect(check({ invoiceNumber: "INV/1" }, [earlier])).toEqual([]);
    expect(check({ invoiceNumber: "INV-01" }, [earlier])).toEqual([]);
  });

  it("raises no flag for the same invoice number from another supplier", () => {
    expect(check({ supplierVatNumber: "LT304455661" }, [earlier])).toEqual([]);
  });

  it("ignores rejected invoices", () => {
    expect(check({}, [stored(invoice, { status: "rejected" })])).toEqual([]);
  });

  it.each(["ready", "flagged", "posted"] as const)("counts %s invoices", (status) => {
    expect(check({}, [stored(invoice, { status })])).toHaveLength(1);
  });

  it("ignores invoices of other companies and invoices without fields", () => {
    expect(check({}, [stored(invoice, { companyId: "company-b" })])).toEqual([]);
    expect(check({}, [stored(invoice, { fields: null })])).toEqual([]);
  });

  it("raises no flag when the supplier VAT number or invoice number is missing", () => {
    const noVat = stored({ ...invoice, supplierVatNumber: null });
    expect(check({ supplierVatNumber: null }, [noVat])).toEqual([]);
    const noNumber = stored({ ...invoice, invoiceNumber: null });
    expect(check({ invoiceNumber: null }, [noNumber])).toEqual([]);
    expect(check({ invoiceNumber: "-- " }, [stored({ ...invoice, invoiceNumber: " " })])).toEqual(
      [],
    );
  });
});
