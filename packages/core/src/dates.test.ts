import { describe, expect, it } from "vitest";
import { toIsoDate } from "./dates.ts";

describe("toIsoDate", () => {
  it.each([
    ["2026-01-31", "2026-01-31"],
    [" 2026.02.28 ", "2026-02-28"],
    ["2026/3/5", "2026-03-05"],
    ["2028-02-29", "2028-02-29"],
  ])("reads %j as %s", (text, iso) => {
    expect(toIsoDate(text)).toBe(iso);
  });

  it.each(["2026-02-30", "2026-13-01", "31.01.2026", "01/02/2026", "9 Oct 2026", ""])(
    "rejects %j",
    (text) => {
      expect(toIsoDate(text)).toBeNull();
    },
  );
});
