import { describe, expect, it } from "vitest";
import { formatDate, formatMoney, formatQuantity } from "./labels.ts";

describe("invoice formatting", () => {
  it("formats money the Lithuanian and the English way", () => {
    expect(formatMoney(123456789, "lt")).toBe("1 234 567,89");
    expect(formatMoney(123456789, "en")).toBe("1,234,567.89");
    expect(formatMoney(5, "lt")).toBe("0,05");
    expect(formatMoney(-1000, "en")).toBe("-10.00");
  });

  it("formats decimal quantities with the language's separator", () => {
    expect(formatQuantity(10.5, "lt")).toBe("10,5");
    expect(formatQuantity(10.5, "en")).toBe("10.5");
  });

  it("formats dates in short and long styles", () => {
    expect(formatDate("2026-11-03", "lt", "short")).toBe("2026-11-03");
    expect(formatDate("2026-11-03", "lt", "long")).toBe("2026 m. lapkričio 3 d.");
    expect(formatDate("2026-11-03", "en", "short")).toBe("3 Nov 2026");
    expect(formatDate("2026-11-03", "en", "long")).toBe("November 3, 2026");
  });
});
