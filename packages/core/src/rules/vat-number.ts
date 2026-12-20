/**
 * A VAT number as the rules compare it: whitespace removed, upper case
 * ("lt 1234 5671 5" → "LT123456715"); `null` when missing or blank. Nothing
 * else is changed: dashes, dots or a mistyped digit still make it differ.
 */
export function normalizeVatNumber(vatNumber: string | null): string | null {
  const normalized = vatNumber?.replace(/\s+/g, "").toUpperCase();
  return normalized ? normalized : null;
}

/** The supplier with this normalized VAT number, if any; never one for a missing number. */
export function findSupplierByVat<S extends { vatNumber: string }>(
  suppliers: readonly S[],
  vat: string | null,
): S | undefined {
  if (vat === null) return undefined;
  return suppliers.find((supplier) => normalizeVatNumber(supplier.vatNumber) === vat);
}
