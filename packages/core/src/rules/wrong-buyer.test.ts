import { describe, expect, it } from "vitest";
import { context, invoice } from "./test-fixtures.ts";
import { wrongBuyer } from "./wrong-buyer.ts";

const withBuyer = (buyerVatNumber: string | null) => ({ ...invoice, buyerVatNumber });

describe("wrong_buyer", () => {
  it("raises no flag when the buyer is the current company", () => {
    expect(wrongBuyer(invoice, context)).toEqual([]);
  });

  it("ignores case and spaces", () => {
    expect(wrongBuyer(withBuyer("lt 1000 0987 6512"), context)).toEqual([]);
  });

  it("raises a hard flag when the buyer VAT number is another company's", () => {
    expect(wrongBuyer(withBuyer("LT100001234517"), context)).toEqual([
      {
        code: "wrong_buyer",
        severity: "hard",
        reason:
          "Buyer VAT number LT100001234517 is not this company's (LT100009876512); the invoice may be misrouted.",
      },
    ]);
  });

  it("leaves a missing buyer VAT number to missing_required_field", () => {
    expect(wrongBuyer(withBuyer(null), context)).toEqual([]);
  });
});
