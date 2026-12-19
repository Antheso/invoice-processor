import { describe, expect, it } from "vitest";
import type { InvoiceFields } from "../invoice.ts";
import { runRules, type RuleContext } from "./index.ts";
import { missingRequiredField } from "./missing-required-field.ts";

/** Only the rule under test; the other rules have their own tests. */
const checkRequired = (fields: InvoiceFields, context: RuleContext) =>
  runRules(fields, context, [missingRequiredField]);

const complete: InvoiceFields = {
  supplierName: "UAB Example",
  supplierVatNumber: "LT123456715",
  buyerName: "UAB Buyer",
  buyerVatNumber: "LT100009876512",
  invoiceNumber: "INV-1",
  issueDate: "2026-01-15",
  dueDate: "2026-02-15",
  currency: "EUR",
  lineItems: [],
  netTotal: 10000,
  vatTotal: 2100,
  grossTotal: 12100,
};

const context: RuleContext = {
  company: { id: "company-a", name: "A", vatNumber: "LT100009876512" },
  suppliers: [],
  existingInvoices: [],
};

describe("missing_required_field", () => {
  it("raises no flag when every required field is present", () => {
    expect(checkRequired(complete, context)).toEqual([]);
  });

  it.each([
    ["invoiceNumber", "invoice number"],
    ["issueDate", "issue date"],
    ["supplierName", "supplier name"],
    ["buyerVatNumber", "buyer VAT number"],
    ["grossTotal", "gross total"],
  ] as const)("raises a hard flag when %s is missing", (field, label) => {
    const flags = checkRequired({ ...complete, [field]: null }, context);
    expect(flags).toEqual([
      { code: "missing_required_field", severity: "hard", reason: `Missing ${label}.` },
    ]);
  });

  it("treats a blank string as missing and lists every missing field in one flag", () => {
    const flags = checkRequired({ ...complete, invoiceNumber: "  ", supplierName: null }, context);
    expect(flags).toEqual([
      {
        code: "missing_required_field",
        severity: "hard",
        reason: "Missing invoice number, supplier name.",
      },
    ]);
  });

  it("does not require the optional fields", () => {
    const flags = checkRequired(
      { ...complete, dueDate: null, supplierVatNumber: null, buyerName: null, netTotal: null },
      context,
    );
    expect(flags).toEqual([]);
  });

  it("accepts a gross total of zero", () => {
    expect(checkRequired({ ...complete, grossTotal: 0 }, context)).toEqual([]);
  });
});
