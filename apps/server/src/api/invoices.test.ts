import type { Store } from "@invoice-processor/core/store";
import { beforeEach, describe, expect, it } from "vitest";
import { companyA, fieldsFor, seededStore, testApp } from "../test-helpers.ts";

const extraction = {
  rawOutput: "{}",
  metadata: { model: "stub", promptVersion: "test", timestamp: "2026-01-20T10:00:00.000Z" },
};

describe("GET /api/invoices", () => {
  let store: Store;

  beforeEach(() => {
    store = seededStore();
    store.insertInvoice(companyA.id, {
      fileName: "inv-001.pdf",
      sha256: "1".repeat(64),
      fields: fieldsFor(companyA, "INV-1"),
      status: "posted",
      flags: [],
      extraction,
    });
    store.insertInvoice(companyA.id, {
      fileName: "inv-002.pdf",
      sha256: "2".repeat(64),
      fields: null,
      status: "flagged",
      flags: [{ code: "extraction_failed", severity: "hard", reason: "Extraction failed: boom" }],
      extraction: { ...extraction, rawOutput: null },
    });
  });

  it("lists the company's invoices as summaries, without the extraction", async () => {
    const app = testApp(store);

    const response = await app.inject({ method: "GET", url: "/api/invoices" });

    expect(response.statusCode).toBe(200);
    const { invoices } = response.json();
    expect(invoices).toEqual([
      {
        id: expect.any(String),
        fileName: "inv-001.pdf",
        supplierName: "UAB Supplier",
        invoiceNumber: "INV-1",
        grossTotal: 12100,
        status: "posted",
        flagCount: 0,
        flagCodes: [],
        createdAt: expect.any(String),
      },
      {
        id: expect.any(String),
        fileName: "inv-002.pdf",
        supplierName: null,
        invoiceNumber: null,
        grossTotal: null,
        status: "flagged",
        flagCount: 1,
        flagCodes: ["extraction_failed"],
        createdAt: expect.any(String),
      },
    ]);
  });

  it("filters by status", async () => {
    const app = testApp(store);

    const response = await app.inject({ method: "GET", url: "/api/invoices?status=flagged" });

    expect(response.statusCode).toBe(200);
    expect(
      response.json().invoices.map((invoice: { fileName: string }) => invoice.fileName),
    ).toEqual(["inv-002.pdf"]);
  });

  it("rejects an unknown status with 400", async () => {
    const app = testApp(store);

    const response = await app.inject({ method: "GET", url: "/api/invoices?status=paid" });

    expect(response.statusCode).toBe(400);
    expect(response.json().error).toMatch(/status/);
  });
});
