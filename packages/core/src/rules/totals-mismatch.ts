import { formatEuros, vatAmountFor } from "../money.ts";
import type { Rule } from "./index.ts";

/** How far a line's VAT may be from net × rate, and a header total from the lines' sum. */
const LINE_VAT_TOLERANCE_CENTS = 1;
const HEADER_TOLERANCE_CENTS = 2;

function sum(values: number[]): number {
  return values.reduce((total, value) => total + value, 0);
}

/**
 * Hard: a line's VAT differs from net × rate by more than 1 cent, a header
 * total differs from the sum of the lines by more than 2 cents, or net total
 * + VAT total ≠ gross total. A line is compared with net × rate rounded to
 * the cent (the amount the reason shows); a line whose VAT was computed in
 * code is not, since it can't disagree. Missing totals and invoices without
 * lines skip the checks they'd need (`missing_required_field` covers a
 * missing gross total).
 */
export const totalsMismatch: Rule = (fields) => {
  const problems: string[] = [];
  const lines = fields.lineItems;

  lines.forEach((line, index) => {
    if (line.vatAmountComputed) return;
    const expected = vatAmountFor(line.net, line.vatRate);
    if (Math.abs(line.vatAmount - expected) > LINE_VAT_TOLERANCE_CENTS) {
      problems.push(
        `Line ${index + 1}: VAT ${formatEuros(line.vatAmount)} ≠ ${line.vatRate}% of ` +
          `${formatEuros(line.net)} (${formatEuros(expected)}).`,
      );
    }
  });

  if (lines.length > 0) {
    const lineNet = sum(lines.map((line) => line.net));
    const lineVat = sum(lines.map((line) => line.vatAmount));
    const headers = [
      { label: "Net total", header: fields.netTotal, fromLines: lineNet },
      { label: "VAT total", header: fields.vatTotal, fromLines: lineVat },
      { label: "Gross total", header: fields.grossTotal, fromLines: lineNet + lineVat },
    ];
    for (const { label, header, fromLines } of headers) {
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
