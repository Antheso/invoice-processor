import { afterAll, describe, expect, it } from "vitest";
import { buildApp } from "./app.ts";

describe("GET /api/health", () => {
  const app = buildApp();
  afterAll(() => app.close());

  it("reports ok and the app name from core", async () => {
    const response = await app.inject({ method: "GET", url: "/api/health" });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ status: "ok", name: "Invoice Processor" });
  });
});
