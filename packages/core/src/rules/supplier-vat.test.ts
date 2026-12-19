import { describe, expect, it } from "vitest";
import { invalidVatFormat, missingVatNumber, unknownSupplier } from "./supplier-vat.ts";
import { context, invoice } from "./test-fixtures.ts";

const withVat = (supplierVatNumber: string | null) => ({ ...invoice, supplierVatNumber });

describe("missing_vat_number", () => {
  it("raises no flag when the supplier VAT number is present", () => {
    expect(missingVatNumber(invoice, context)).toEqual([]);
  });

  it.each([null, "", "   "])("raises a soft flag when it is %j", (vat) => {
    expect(missingVatNumber(withVat(vat), context)).toEqual([
      {
        code: "missing_vat_number",
        severity: "soft",
        reason: "The invoice shows no supplier VAT number.",
      },
    ]);
  });
});

describe("invalid_vat_format", () => {
  it.each([
    ["LT123456715", "LT, 9 digits"],
    ["LT100002233419", "LT, 12 digits"],
    ["LV40003123456", "LV, 11 digits"],
    ["PL5213456789", "PL, 10 digits"],
    ["lt123456715", "lower-case prefix"],
    ["LT 1234 5671 5", "spaces"],
  ])("accepts %s (%s)", (vat) => {
    expect(invalidVatFormat(withVat(vat), context)).toEqual([]);
  });

  it.each([
    ["LT12345671", "LT needs 9 or 12 digits; LT12345671 has 8."],
    ["LT1234567150", "LT needs 9 or 12 digits; LT1234567150 has 10."],
    ["LT1234567150123", "LT needs 9 or 12 digits; LT1234567150123 has 13."],
    ["LV4000312345", "LV needs 11 digits; LV4000312345 has 10."],
    ["PL52134567890", "PL needs 10 digits; PL52134567890 has 11."],
    ["LT12345671X", "LT needs 9 or 12 digits; LT12345671X has other characters."],
    ["LT-123456715", "LT needs 9 or 12 digits; LT-123456715 has other characters."],
  ])("flags %s", (vat, detail) => {
    expect(invalidVatFormat(withVat(vat), context)).toEqual([
      {
        code: "invalid_vat_format",
        severity: "soft",
        reason: `Supplier VAT number format is invalid: ${detail}`,
      },
    ]);
  });

  it.each(["123456715", "DE123456789"])("flags %s, which has no LT, LV or PL prefix", (vat) => {
    expect(invalidVatFormat(withVat(vat), context)).toEqual([
      {
        code: "invalid_vat_format",
        severity: "soft",
        reason: `Supplier VAT number format is invalid: ${vat} doesn't start with LT, LV or PL.`,
      },
    ]);
  });

  it("leaves a missing VAT number to missing_vat_number", () => {
    expect(invalidVatFormat(withVat(null), context)).toEqual([]);
  });
});

describe("unknown_supplier", () => {
  it("raises no flag when a supplier of the company has this VAT number", () => {
    expect(unknownSupplier(invoice, context)).toEqual([]);
  });

  it("ignores case and spaces", () => {
    expect(unknownSupplier(withVat(" lt 123456715 "), context)).toEqual([]);
  });

  it("raises a soft flag when no supplier has exactly this VAT number", () => {
    expect(unknownSupplier(withVat("LT123456716"), context)).toEqual([
      {
        code: "unknown_supplier",
        severity: "soft",
        reason: "No supplier with VAT number LT123456716 in the supplier list.",
      },
    ]);
  });

  it("does not match a supplier of another company", () => {
    const other = { ...context.suppliers[0]!, companyId: "company-b" };
    expect(unknownSupplier(invoice, { ...context, suppliers: [other] })).toHaveLength(1);
  });

  it("raises a soft flag when the VAT number is missing, so the supplier can't be matched", () => {
    expect(unknownSupplier(withVat(null), context)).toEqual([
      {
        code: "unknown_supplier",
        severity: "soft",
        reason: "No supplier VAT number to match against the supplier list.",
      },
    ]);
  });
});
