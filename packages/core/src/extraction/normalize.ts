import { toIsoDate } from "../dates.ts";
import { InvoiceFieldsSchema, type InvoiceFields, type LineItem } from "../invoice.ts";
import { toCents, vatAmountFor } from "../money.ts";
import type { RawExtraction, RawLineItem } from "./schema.ts";

/** Trims and collapses whitespace; a blank string becomes null. */
export function cleanText(text: string | null): string | null {
  const cleaned = text?.replace(/\s+/g, " ").trim();
  return cleaned ? cleaned : null;
}

/** VAT numbers and currency codes: no whitespace, upper case. */
export function cleanCode(text: string | null): string | null {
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
  const net = toCents(item.net);
  const vatRate = Math.round(item.vatRate);
  const line = {
    description: cleanText(item.description) ?? "",
    quantity: item.quantity,
    unitPrice: toCents(item.unitPrice),
    net,
    vatRate,
  };
  // A row without a printed VAT amount gets it computed here, in code,
  // rather than by the model, and is marked so the rules know it wasn't read.
  return item.vatAmount === null
    ? { ...line, vatAmount: vatAmountFor(net, vatRate), vatAmountComputed: true }
    : { ...line, vatAmount: toCents(item.vatAmount) };
}

/**
 * The one conversion from the model's validated output to normalized invoice
 * fields: money to integer cents, dates to `YYYY-MM-DD`, VAT rates to whole
 * percentages, text trimmed. Expects input that passed `RawExtractionSchema`;
 * the result is checked against `InvoiceFieldsSchema` so the two can't drift.
 */
export function normalizeExtraction(raw: RawExtraction): InvoiceFields {
  return InvoiceFieldsSchema.parse({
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
  });
}
