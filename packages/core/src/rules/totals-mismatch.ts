import type { LineItem } from "../invoice.ts";
import { formatEuros, vatAmountFor } from "../money.ts";
import type { Rule } from "./index.ts";

/** How far a line's VAT may be from net × rate, and a header total from the lines' sum. */
const LINE_VAT_TOLERANCE_CENTS = 1;
const HEADER_TOLERANCE_CENTS = 2;

/** The line's VAT as used in sums: recomputed when it was computed in code, never read. */
function lineVat(line: LineItem): number {
  return line.vatAmountComputed ? vatAmountFor(line.net, line.vatRate) : line.vatAmount;
}

function sum(values: number[]): number {
  return values.reduce((total, value) => total + value, 0);
}

/**
 * Hard: a line's VAT differs from net × rate by more than 1 cent, a header
 * total differs from the sum of the lines by more than 2 cents, or net total
 * + VAT total ≠ gross total. Lines are compared with the exact net × rate,
 * not a rounded amount. Missing totals and invoices without lines skip the
 * checks they'd need (`missing_required_field` covers a missing gross total).
 */
export const totalsMismatch: Rule = (fields) => {
  const problems: string[] = [];
  const lines = fields.lineItems;

  lines.forEach((line, index) => {
    if (line.vatAmountComputed) return;
    // Both sides in hundredths of a cent, so the comparison is exact.
    const offBy = Math.abs(line.vatAmount * 100 - line.net * line.vatRate);
    if (offBy > LINE_VAT_TOLERANCE_CENTS * 100) {
      problems.push(
        `Line ${index + 1}: VAT ${formatEuros(line.vatAmount)} ≠ ${line.vatRate}% of ` +
          `${formatEuros(line.net)} (${formatEuros(vatAmountFor(line.net, line.vatRate))}).`,
      );
    }
  });

  if (lines.length > 0) {
    const lineNet = sum(lines.map((line) => line.net));
    const lineVatTotal = sum(lines.map(lineVat));
    const headers: Array<[string, number | null, number]> = [
      ["Net total", fields.netTotal, lineNet],
      ["VAT total", fields.vatTotal, lineVatTotal],
      ["Gross total", fields.grossTotal, lineNet + lineVatTotal],
    ];
    for (const [label, header, fromLines] of headers) {
      if (header !== null && Math.abs(header - fromLines) > HEADER_TOLERANCE_CENTS) {
        problems.push(
          `${label} ${formatEuros(header)} ≠ sum of the lines ${formatEuros(fromLines)}.`,
        );
      }
    }
  }

  const { netTotal, vatTotal, grossTotal } = fields;
  if (netTotal !== null && vatTotal !== null && grossTotal !== null) {
    if (netTotal + vatTotal !== grossTotal) {
      problems.push(
        `Net total ${formatEuros(netTotal)} + VAT total ${formatEuros(vatTotal)} = ` +
          `${formatEuros(netTotal + vatTotal)} ≠ gross total ${formatEuros(grossTotal)}.`,
      );
    }
  }

  if (problems.length === 0) return [];
  return [{ code: "totals_mismatch", severity: "hard", reason: problems.join(" ") }];
};
