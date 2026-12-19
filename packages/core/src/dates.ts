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
