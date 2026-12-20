import type { Rule } from "./index.ts";
import { normalizeVatNumber } from "./vat-number.ts";

/**
 * Hard: the buyer VAT number isn't the current company's (the invoice was
 * misrouted). A missing one is left to `missing_required_field`.
 */
export const wrongBuyer: Rule = (fields, { company }) => {
  const buyer = normalizeVatNumber(fields.buyerVatNumber);
  const own = normalizeVatNumber(company.vatNumber);
  if (buyer === null || buyer === own) return [];
  return [
    {
      code: "wrong_buyer",
      severity: "hard",
      reason: `Buyer VAT number ${buyer} is not this company's (${own}); the invoice may be misrouted.`,
    },
  ];
};
