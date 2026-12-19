import { describe, expect, it } from "vitest";
import { normalizeExtraction, toCents, toIsoDate } from "./normalize.ts";
import { RawExtractionSchema, type RawExtraction } from "./schema.ts";

describe("toCents", () => {
  it.each([
    [0, 0],
    [12.34, 1234],
    [1771.65, 177165],
    [-5.1, -510],
    [100, 10000],
  ])("converts %d to %d cents", (euros, cents) => {
    expect(toCents(euros)).toBe(cents);
  });

  it("avoids float drift on values that multiply badly", () => {
    // 1.005 * 100 === 100.49999999999999, 4.35 * 100 === 434.99999999999994
    expect(toCents(1.005)).toBe(101);
    expect(toCents(4.35)).toBe(435);
    expect(toCents(1.15)).toBe(115);
    expect(toCents(8.675)).toBe(868);
  });

  it("rounds sub-cent amounts half away from zero", () => {
    expect(toCents(0.125)).toBe(13);
    expect(toCents(0.1249)).toBe(12);
    expect(toCents(-0.125)).toBe(-13);
    expect(toCents(0.004)).toBe(0);
  });

  it("handles numbers JavaScript prints in exponent notation", () => {
    expect(toCents(1e-7)).toBe(0);
    expect(toCents(5e-3)).toBe(1);
    expect(toCents(1.5e3)).toBe(150000);
  });

  it("rejects amounts that are not finite or too large", () => {
    expect(() => toCents(Number.NaN)).toThrow();
    expect(() => toCents(Number.POSITIVE_INFINITY)).toThrow();
    expect(() => toCents(1e20)).toThrow();
  });
});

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

describe("toIsoDate", () => {
  it.each([
    ["2026-01-31", "2026-01-31"],
    [" 2026.02.28 ", "2026-02-28"],
    ["2026/3/5", "2026-03-05"],
    ["2028-02-29", "2028-02-29"],
  ])("reads %j as %s", (text, iso) => {
    expect(toIsoDate(text)).toBe(iso);
  });

  it.each(["2026-02-30", "2026-13-01", "31.01.2026", "01/02/2026", "9 Oct 2026", ""])(
    "rejects %j",
    (text) => {
      expect(toIsoDate(text)).toBeNull();
    },
  );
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
