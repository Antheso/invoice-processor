import { describe, expect, it } from "vitest";
import type { Flag } from "./flags.ts";
import { approvalBlockers, needsOverrideReason } from "./review.ts";

const totals: Flag = { code: "totals_mismatch", severity: "hard", reason: "Totals differ" };
const posting: Flag = { code: "posting_failed", severity: "hard", reason: "ERP down" };
const supplier: Flag = { code: "unknown_supplier", severity: "soft", reason: "Unknown" };

describe("approval rules", () => {
  it("blocks approval on every hard flag except posting_failed", () => {
    expect(approvalBlockers([totals, posting, supplier])).toEqual([totals]);
    expect(approvalBlockers([posting])).toEqual([]);
    expect(approvalBlockers([])).toEqual([]);
  });

  it("needs an override reason only while soft flags remain", () => {
    expect(needsOverrideReason([supplier, posting])).toBe(true);
    expect(needsOverrideReason([posting])).toBe(false);
    expect(needsOverrideReason([])).toBe(false);
  });
});
