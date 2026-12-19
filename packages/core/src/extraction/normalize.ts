import type { InvoiceFields, LineItem } from "../invoice.ts";
import type { RawExtraction, RawLineItem } from "./schema.ts";

/**
 * Converts a decimal euro amount to integer cents, rounding half away from
 * zero. Works on the number's decimal digits rather than `x * 100`, so values
 * like 1.005 or 4.35 don't drift (`4.35 * 100` is 434.99999999999994).
 */
export function toCents(euros: number): number {
  if (!Number.isFinite(euros)) {
    throw new RangeError(`Not a finite amount: ${euros}`);
  }
  // String(x) is the shortest decimal that round-trips to x.
  const match = /^(-?)(\d+)(?:\.(\d+))?(?:e([+-]?\d+))?$/.exec(String(euros));
  if (!match) throw new RangeError(`Unexpected number format: ${euros}`);
  const [, sign = "", whole = "", fraction = "", exponent = "0"] = match;
  const digits = whole + fraction;
  // Position of the decimal point in `digits` after multiplying by 100.
  const point = whole.length + Number(exponent) + 2;

  const padded = point > digits.length ? digits.padEnd(point, "0") : digits;
  const integerPart = point > 0 ? padded.slice(0, point) : "0";
  const firstDropped = point >= 0 ? (padded[point] ?? "0") : "0";

  let cents = BigInt(integerPart);
  if (firstDropped >= "5") cents += 1n;
  const result = Number(sign === "-" ? -cents : cents);
  if (!Number.isSafeInteger(result)) {
    throw new RangeError(`Amount too large: ${euros}`);
  }
  return result === 0 ? 0 : result; // no -0
}

/**
 * Parses a year-first date (`2026-01-31`, `2026.01.31` or `2026/1/31`) into
 * `YYYY-MM-DD`. Returns null for anything else, including impossible dates.
 * Day-first formats are rejected on purpose: `01/02/2026` is ambiguous.
 */
export function toIsoDate(text: string): string | null {
  const match = /^(\d{4})[-./](\d{1,2})[-./](\d{1,2})$/.exec(text.trim());
  if (!match) return null;
  const [year, month, day] = match.slice(1).map(Number) as [number, number, number];
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }
  return date.toISOString().slice(0, 10);
}

/** Whether a VAT rate is a whole percentage between 0 and 100 (e.g. 21.0). */
export function isWholePercentage(rate: number): boolean {
  return (
    Number.isFinite(rate) && rate >= 0 && rate <= 100 && Math.abs(rate - Math.round(rate)) < 1e-6
  );
}

/** Trims and collapses whitespace; a blank string becomes null. */
function cleanText(text: string | null): string | null {
  const cleaned = text?.replace(/\s+/g, " ").trim();
  return cleaned ? cleaned : null;
}

/** VAT numbers and currency codes: no whitespace, upper case. */
function cleanCode(text: string | null): string | null {
  const cleaned = text?.replace(/\s+/g, "").toUpperCase();
  return cleaned ? cleaned : null;
}

function centsOrNull(euros: number | null): number | null {
  return euros === null ? null : toCents(euros);
}

function dateOrNull(text: string | null): string | null {
  return text === null ? null : toIsoDate(text);
}

function normalizeLineItem(item: RawLineItem): LineItem {
  return {
    description: cleanText(item.description) ?? "",
    quantity: item.quantity,
    unitPrice: toCents(item.unitPrice),
    net: toCents(item.net),
    vatRate: Math.round(item.vatRate),
    vatAmount: toCents(item.vatAmount),
  };
}

/**
 * The one conversion from the model's validated output to normalized invoice
 * fields: money to integer cents, dates to `YYYY-MM-DD`, VAT rates to whole
 * percentages, text trimmed. Expects input that passed `RawExtractionSchema`.
 */
export function normalizeExtraction(raw: RawExtraction): InvoiceFields {
  return {
    supplierName: cleanText(raw.supplierName),
    supplierVatNumber: cleanCode(raw.supplierVatNumber),
    buyerName: cleanText(raw.buyerName),
    buyerVatNumber: cleanCode(raw.buyerVatNumber),
    invoiceNumber: cleanText(raw.invoiceNumber),
    issueDate: dateOrNull(raw.issueDate),
    dueDate: dateOrNull(raw.dueDate),
    currency: cleanCode(raw.currency),
    lineItems: raw.lineItems.map(normalizeLineItem),
    netTotal: centsOrNull(raw.netTotal),
    vatTotal: centsOrNull(raw.vatTotal),
    grossTotal: centsOrNull(raw.grossTotal),
  };
}
