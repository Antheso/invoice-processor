import { describe, expect, it } from "vitest";
import { companyB, seededStore, testApp } from "../test-helpers.ts";

describe("company resolution", () => {
  it("uses the X-Company-Id header when given", async () => {
    const store = seededStore();
    store.insertInvoice(companyB.id, {
      fileName: "b.pdf",
      sha256: "b".repeat(64),
      fields: null,
      status: "flagged",
      flags: [],
      extraction: {
        rawOutput: null,
        metadata: { model: "stub", promptVersion: "test", timestamp: "2026-01-20T10:00:00.000Z" },
      },
    });
    const app = testApp(store);

    const response = await app.inject({
      method: "GET",
      url: "/api/invoices",
      headers: { "x-company-id": companyB.id },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json().invoices.map((i: { fileName: string }) => i.fileName)).toEqual([
      "b.pdf",
    ]);
  });

  it("rejects an unknown company with 404 on every /api route", async () => {
    const app = testApp(seededStore());

    for (const [method, url] of [
      ["GET", "/api/invoices"],
      ["POST", "/api/pipeline/run"],
    ] as const) {
      const response = await app.inject({
        method,
        url,
        headers: { "x-company-id": "company-unknown" },
      });
      expect(response.statusCode, `${method} ${url}`).toBe(404);
      expect(response.json()).toEqual({ error: "Unknown company: company-unknown" });
    }
  });

  it("rejects an unknown default company with 404", async () => {
    const app = testApp(seededStore(), { defaultCompanyId: "company-unknown" });

    const response = await app.inject({ method: "GET", url: "/api/invoices" });

    expect(response.statusCode).toBe(404);
  });
});
