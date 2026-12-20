/**
 * A VAT number as the rules compare it: whitespace removed, upper case
 * ("lt 1234 5671 5" → "LT123456715"); `null` when missing or blank. Nothing
 * else is changed: dashes, dots or a mistyped digit still make it differ.
 */
export function normalizeVatNumber(vatNumber: string | null): string | null {
  const normalized = vatNumber?.replace(/\s+/g, "").toUpperCase();
  return normalized ? normalized : null;
}
