import { describe, expect, it } from "vitest";
import { formatEuros, isWholePercentage, toCents, vatAmountFor } from "./money.ts";

describe("toCents", () => {
  it.each([
    [0, 0],
    [12.34, 1234],
    [1771.65, 177165],
    [-5.1, -510],
    [100, 10000],
  ])("converts %d to %d cents", (euros, cents) => {
    expect(toCents(euros)).toBe(cents);
  });

  it("avoids float drift on values that multiply badly", () => {
    // 1.005 * 100 === 100.49999999999999, 4.35 * 100 === 434.99999999999994
    expect(toCents(1.005)).toBe(101);
    expect(toCents(4.35)).toBe(435);
    expect(toCents(1.15)).toBe(115);
    expect(toCents(8.675)).toBe(868);
  });

  it("rounds sub-cent amounts half away from zero", () => {
    expect(toCents(0.125)).toBe(13);
    expect(toCents(0.1249)).toBe(12);
    expect(toCents(-0.125)).toBe(-13);
    expect(toCents(0.004)).toBe(0);
  });

  it("handles numbers JavaScript prints in exponent notation", () => {
    expect(toCents(1e-7)).toBe(0);
    expect(toCents(5e-3)).toBe(1);
    expect(toCents(1.5e3)).toBe(150000);
  });

  it("rejects amounts that are not finite or too large", () => {
    expect(() => toCents(Number.NaN)).toThrow();
    expect(() => toCents(Number.POSITIVE_INFINITY)).toThrow();
    expect(() => toCents(1e20)).toThrow();
  });
});

describe("vatAmountFor", () => {
  it.each([
    [10000, 21, 2100],
    [36677, 21, 7702], // 77.0217
    [12460, 21, 2617], // 26.166
    [250, 9, 23], // 22.5 rounds half away from zero
    [-250, 9, -23],
    [12345, 0, 0],
  ])("VAT on %d cents at %d %% is %d cents", (net, rate, vat) => {
    expect(vatAmountFor(net, rate)).toBe(vat);
  });
});

describe("isWholePercentage", () => {
  it("accepts whole percentages from 0 to 100", () => {
    for (const rate of [0, 5, 21, 21.0000000001, 100]) {
      expect(isWholePercentage(rate), String(rate)).toBe(true);
    }
  });

  it("rejects fractions, out-of-range rates and non-numbers", () => {
    for (const rate of [0.21, 9.5, -1, 101, Number.NaN]) {
      expect(isWholePercentage(rate), String(rate)).toBe(false);
    }
  });
});

describe("formatEuros", () => {
  it.each([
    [420, "4.20 €"],
    [5, "0.05 €"],
    [0, "0.00 €"],
    [214370, "2143.70 €"],
    [-418, "-4.18 €"],
  ])("formats %i cents as %s", (cents, text) => {
    expect(formatEuros(cents)).toBe(text);
  });
});
