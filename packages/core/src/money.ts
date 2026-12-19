/**
 * Converts a decimal amount (e.g. euros) to integer cents, rounding half away from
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

/** Whether a VAT rate is a whole percentage between 0 and 100 (e.g. 21.0). */
export function isWholePercentage(rate: number): boolean {
  return (
    Number.isFinite(rate) && rate >= 0 && rate <= 100 && Math.abs(rate - Math.round(rate)) < 1e-6
  );
}

/**
 * The VAT on a net amount: `net × rate / 100`, in cents, rounded half away
 * from zero. Exact, since cents and whole-percent rates are integers.
 */
export function vatAmountFor(netCents: number, ratePercent: number): number {
  const hundredths = netCents * ratePercent;
  const cents = Math.sign(hundredths) * Math.round(Math.abs(hundredths) / 100);
  return cents === 0 ? 0 : cents;
}

/**
 * Cents as euros for people to read: two decimals, a point, then " €"
 * (e.g. 420 → "4.20 €"). The one place flag reasons format money.
 */
export function formatEuros(cents: number): string {
  const sign = cents < 0 ? "-" : "";
  const abs = Math.abs(cents);
  const euros = Math.floor(abs / 100);
  const rest = String(abs % 100).padStart(2, "0");
  return `${sign}${euros}.${rest} €`;
}
