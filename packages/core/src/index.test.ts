import { describe, expect, it } from "vitest";
import { appName } from "./index.ts";

describe("core", () => {
  it("exports the app name", () => {
    expect(appName).toBe("Invoice Processor");
  });
});
