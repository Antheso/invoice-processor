import type { NewLedgerEntry } from "@invoice-processor/core";
import { describe, expect, it } from "vitest";
import { companyA, companyB, seededStore, testApp } from "../test-helpers.ts";

const entry: NewLedgerEntry = {
  invoiceId: "invoice-1",
  supplierId: "supplier-1",
  supplierName: "UAB Supplier",
  supplierVatNumber: "LT123456715",
  invoiceNumber: "INV-1",
  netTotal: 10000,
  vatTotal: 2100,
  grossTotal: 12100,
};

const asCompany = (id: string) => ({ "x-company-id": id });

describe("mock ERP", () => {
  it("creates a ledger entry and lists it", async () => {
    const app = testApp(seededStore());

    const created = await app.inject({ method: "POST", url: "/mock-erp/entries", payload: entry });

    expect(created.statusCode).toBe(201);
    const stored = {
      ...entry,
      id: expect.any(String),
      companyId: companyA.id,
      postedAt: expect.any(String),
    };
    expect(created.json()).toEqual({ entry: stored });
    const list = await app.inject({ method: "GET", url: "/mock-erp/entries" });
    expect(list.statusCode).toBe(200);
    expect(list.json()).toEqual({ entries: [created.json().entry] });
  });

  it("refuses a duplicate with 409: same supplier VAT and invoice number, after normalizing", async () => {
    const app = testApp(seededStore());
    await app.inject({ method: "POST", url: "/mock-erp/entries", payload: entry });

    const again = await app.inject({
      method: "POST",
      url: "/mock-erp/entries",
      payload: {
        ...entry,
        invoiceId: "invoice-2",
        supplierVatNumber: "lt 123456715",
        invoiceNumber: "inv 1",
      },
    });

    expect(again.statusCode).toBe(409);
    expect(again.json()).toEqual({
      error: "Duplicate entry: invoice inv 1 from supplier LT123456715 is already in the ledger.",
    });
    const list = await app.inject({ method: "GET", url: "/mock-erp/entries" });
    expect(list.json().entries).toHaveLength(1);
  });

  it("refuses a second entry without a supplier VAT number for the same invoice number", async () => {
    const app = testApp(seededStore());
    const noVat = { ...entry, supplierId: null, supplierVatNumber: null };
    await app.inject({ method: "POST", url: "/mock-erp/entries", payload: noVat });

    const again = await app.inject({ method: "POST", url: "/mock-erp/entries", payload: noVat });

    expect(again.statusCode).toBe(409);
  });

  it("accepts the same invoice number from another supplier", async () => {
    const app = testApp(seededStore());
    await app.inject({ method: "POST", url: "/mock-erp/entries", payload: entry });

    const other = await app.inject({
      method: "POST",
      url: "/mock-erp/entries",
      payload: { ...entry, supplierVatNumber: "LT999999999" },
    });

    expect(other.statusCode).toBe(201);
  });

  it("rejects an invalid entry with 400", async () => {
    const app = testApp(seededStore());

    const response = await app.inject({
      method: "POST",
      url: "/mock-erp/entries",
      payload: { ...entry, grossTotal: 121.5 },
    });

    expect(response.statusCode).toBe(400);
    expect(response.json().error).toMatch(/grossTotal/);
  });

  it("keeps each company's ledger apart, duplicates included", async () => {
    const app = testApp(seededStore());
    await app.inject({ method: "POST", url: "/mock-erp/entries", payload: entry });

    const forB = await app.inject({
      method: "POST",
      url: "/mock-erp/entries",
      payload: entry,
      headers: asCompany(companyB.id),
    });
    expect(forB.statusCode).toBe(201);
    expect(forB.json().entry.companyId).toBe(companyB.id);

    const listA = await app.inject({ method: "GET", url: "/mock-erp/entries" });
    const listB = await app.inject({
      method: "GET",
      url: "/mock-erp/entries",
      headers: asCompany(companyB.id),
    });
    expect(listA.json().entries.map((e: { companyId: string }) => e.companyId)).toEqual([
      companyA.id,
    ]);
    expect(listB.json().entries.map((e: { companyId: string }) => e.companyId)).toEqual([
      companyB.id,
    ]);
  });

  it("rejects an unknown company with 404", async () => {
    const app = testApp(seededStore());

    for (const method of ["GET", "POST"] as const) {
      const response = await app.inject({
        method,
        url: "/mock-erp/entries",
        payload: method === "POST" ? entry : undefined,
        headers: asCompany("company-unknown"),
      });
      expect(response.statusCode, method).toBe(404);
      expect(response.json()).toEqual({ error: "Unknown company: company-unknown" });
    }
  });
});
