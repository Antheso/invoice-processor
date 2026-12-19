import { describe, expect, it } from "vitest";
import { normalizeExtraction } from "./normalize.ts";
import { RawExtractionSchema, type RawExtraction } from "./schema.ts";

const raw: RawExtraction = {
  supplierName: "  UAB Example Supplier ",
  supplierVatNumber: "lt 1234 5678 9",
  buyerName: "Example Buyer Ltd",
  buyerVatNumber: null,
  invoiceNumber: " AB-1 ",
  issueDate: "2026-01-31",
  dueDate: "2026.02.28",
  currency: "eur",
  lineItems: [
    {
      description: " Consulting ",
      quantity: 1.5,
      unitPrice: 33.335,
      net: 50,
      vatRate: 21,
      vatAmount: 10.5,
    },
    {
      description: "Delivery",
      quantity: 2,
      unitPrice: 4.35,
      net: 8.7,
      vatRate: 9.0000000001,
      vatAmount: 0.78,
    },
  ],
  netTotal: 58.7,
  vatTotal: 11.28,
  grossTotal: 69.98,
};

describe("normalizeExtraction", () => {
  it("converts the model's decimals into normalized invoice fields", () => {
    expect(normalizeExtraction(raw)).toEqual({
      supplierName: "UAB Example Supplier",
      supplierVatNumber: "LT123456789",
      buyerName: "Example Buyer Ltd",
      buyerVatNumber: null,
      invoiceNumber: "AB-1",
      issueDate: "2026-01-31",
      dueDate: "2026-02-28",
      currency: "EUR",
      lineItems: [
        {
          description: "Consulting",
          quantity: 1.5,
          unitPrice: 3334,
          net: 5000,
          vatRate: 21,
          vatAmount: 1050,
        },
        {
          description: "Delivery",
          quantity: 2,
          unitPrice: 435,
          net: 870,
          vatRate: 9,
          vatAmount: 78,
        },
      ],
      netTotal: 5870,
      vatTotal: 1128,
      grossTotal: 6998,
    });
  });

  it("computes a line's VAT amount in code when the document doesn't show it", () => {
    const fields = normalizeExtraction({
      ...raw,
      lineItems: [
        {
          description: "Hours",
          quantity: 10.5,
          unitPrice: 34.93,
          net: 366.77,
          vatRate: 21,
          vatAmount: null,
        },
      ],
    });
    expect(fields.lineItems[0]?.vatAmount).toBe(7702); // 77.0217 EUR
    expect(fields.lineItems[0]?.vatAmountComputed).toBe(true);
  });

  it("does not mark a VAT amount read from the document as computed", () => {
    const fields = normalizeExtraction(raw);
    expect(fields.lineItems.map((line) => "vatAmountComputed" in line)).toEqual([false, false]);
  });

  it("turns blank strings and missing amounts into null", () => {
    const fields = normalizeExtraction({
      ...raw,
      supplierName: "   ",
      currency: "",
      issueDate: null,
      netTotal: null,
      lineItems: [],
    });
    expect(fields.supplierName).toBeNull();
    expect(fields.currency).toBeNull();
    expect(fields.issueDate).toBeNull();
    expect(fields.netTotal).toBeNull();
    expect(fields.lineItems).toEqual([]);
  });
});

describe("RawExtractionSchema", () => {
  it("accepts a well-formed extraction", () => {
    expect(RawExtractionSchema.safeParse(raw).success).toBe(true);
  });

  it("rejects dates that are not year-first calendar dates", () => {
    expect(RawExtractionSchema.safeParse({ ...raw, issueDate: "9 Oct 2026" }).success).toBe(false);
  });

  it("rejects VAT rates that are not whole percentages", () => {
    const [first] = raw.lineItems;
    for (const vatRate of [0.21, 9.5, -1, 101]) {
      const result = RawExtractionSchema.safeParse({
        ...raw,
        lineItems: [{ ...first, vatRate }],
      });
      expect(result.success, String(vatRate)).toBe(false);
    }
  });

  it("rejects missing fields and wrong types", () => {
    const withoutTotal: Partial<RawExtraction> = { ...raw };
    delete withoutTotal.grossTotal;
    expect(RawExtractionSchema.safeParse(withoutTotal).success).toBe(false);
    expect(RawExtractionSchema.safeParse({ ...raw, netTotal: "58.70" }).success).toBe(false);
  });
});
