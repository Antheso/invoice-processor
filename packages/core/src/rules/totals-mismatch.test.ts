import { describe, expect, it } from "vitest";
import type { InvoiceFields, LineItem } from "../invoice.ts";
import { context, invoice } from "./test-fixtures.ts";
import { totalsMismatch } from "./totals-mismatch.ts";

const [line1, line2] = invoice.lineItems as [LineItem, LineItem];

function check(changes: Partial<InvoiceFields>) {
  return totalsMismatch({ ...invoice, ...changes }, context);
}

function reasons(changes: Partial<InvoiceFields>) {
  return check(changes).map((flag) => [flag.code, flag.severity, flag.reason]);
}

describe("totals_mismatch", () => {
  it("raises no flag when lines and totals agree", () => {
    expect(check({})).toEqual([]);
  });

  describe("line VAT vs net × rate (more than 1 cent apart)", () => {
    it("accepts a line VAT exactly 1 cent off", () => {
      expect(check({ lineItems: [{ ...line1, vatAmount: 2101 }, line2] })).toEqual([]);
      expect(check({ lineItems: [{ ...line1, vatAmount: 2099 }, line2] })).toEqual([]);
    });

    it("flags a line VAT 2 cents off, naming the line and amounts", () => {
      // 4.20 € vs 4.179 €: 2.1 cents apart; the lines' VAT sum stays within 2 cents of the header.
      expect(reasons({ lineItems: [line1, { ...line2, vatAmount: 420 }] })).toEqual([
        ["totals_mismatch", "hard", "Line 2: VAT 4.20 € ≠ 21% of 19.90 € (4.18 €)."],
      ]);
    });

    it("compares with net × rate rounded to the cent", () => {
      // 9 % of 2.50 € is 22.5 cents, rounded 23: 22 and 24 are within 1 cent, 21 and 25 are not.
      const half = { ...line1, net: 250, vatRate: 9 };
      const totals = { netTotal: 250, vatTotal: null, grossTotal: null };
      expect(check({ ...totals, lineItems: [{ ...half, vatAmount: 22 }] })).toEqual([]);
      expect(check({ ...totals, lineItems: [{ ...half, vatAmount: 23 }] })).toEqual([]);
      expect(check({ ...totals, lineItems: [{ ...half, vatAmount: 24 }] })).toEqual([]);
      expect(check({ ...totals, lineItems: [{ ...half, vatAmount: 21 }] })).toHaveLength(1);
      expect(check({ ...totals, lineItems: [{ ...half, vatAmount: 25 }] })).toHaveLength(1);
    });

    it("does not check a VAT amount computed in code against net × rate", () => {
      const computed = { ...line2, vatAmount: 420, vatAmountComputed: true as const };
      expect(check({ lineItems: [line1, computed] })).toEqual([]);
    });

    it("still counts a computed VAT amount in the header comparison", () => {
      const computed = { ...line2, vatAmountComputed: true as const };
      expect(reasons({ lineItems: [line1, computed], vatTotal: 2600, grossTotal: 14590 })).toEqual([
        [
          "totals_mismatch",
          "hard",
          "VAT total 26.00 € ≠ sum of the lines 25.18 €. " +
            "Gross total 145.90 € ≠ sum of the lines 145.08 €.",
        ],
      ]);
    });
  });

  describe("header totals vs the sum of the lines (more than 2 cents apart)", () => {
    it("accepts header totals exactly 2 cents off", () => {
      expect(check({ netTotal: 11992, grossTotal: 14510 })).toEqual([]);
      expect(check({ vatTotal: 2516, grossTotal: 14506 })).toEqual([]);
    });

    it("flags a net total 3 cents off", () => {
      // The gross total is kept consistent with the header, so it is 3 cents off the lines too.
      expect(reasons({ netTotal: 11993, grossTotal: 14511 })).toEqual([
        [
          "totals_mismatch",
          "hard",
          "Net total 119.93 € ≠ sum of the lines 119.90 €. " +
            "Gross total 145.11 € ≠ sum of the lines 145.08 €.",
        ],
      ]);
    });

    it("flags a VAT total 3 cents off", () => {
      expect(reasons({ vatTotal: 2515, grossTotal: 14505 })).toEqual([
        [
          "totals_mismatch",
          "hard",
          "VAT total 25.15 € ≠ sum of the lines 25.18 €. " +
            "Gross total 145.05 € ≠ sum of the lines 145.08 €.",
        ],
      ]);
    });

    it("flags a gross total more than 2 cents off the lines even when net and VAT are within", () => {
      expect(reasons({ netTotal: 11992, vatTotal: 2520, grossTotal: 14512 })).toEqual([
        ["totals_mismatch", "hard", "Gross total 145.12 € ≠ sum of the lines 145.08 €."],
      ]);
    });

    it("skips the comparison when the invoice has no lines", () => {
      expect(check({ lineItems: [] })).toEqual([]);
    });
  });

  describe("net total + VAT total = gross total (exact)", () => {
    it("flags a gross total 1 cent off", () => {
      expect(reasons({ grossTotal: 14509 })).toEqual([
        [
          "totals_mismatch",
          "hard",
          "Net total 119.90 € + VAT total 25.18 € = 145.08 € ≠ gross total 145.09 €.",
        ],
      ]);
    });

    it("skips checks whose totals are missing", () => {
      expect(check({ netTotal: null, vatTotal: null, grossTotal: null })).toEqual([]);
      expect(check({ lineItems: [], vatTotal: null, grossTotal: 1 })).toEqual([]);
    });
  });

  it("lists every problem in one flag", () => {
    const flags = check({ lineItems: [line1, { ...line2, vatAmount: 420 }], grossTotal: 14600 });
    expect(flags).toHaveLength(1);
    expect(flags[0]?.reason).toBe(
      "Line 2: VAT 4.20 € ≠ 21% of 19.90 € (4.18 €). " +
        "Gross total 146.00 € ≠ sum of the lines 145.10 €. " +
        "Net total 119.90 € + VAT total 25.18 € = 145.08 € ≠ gross total 146.00 €.",
    );
  });
});
