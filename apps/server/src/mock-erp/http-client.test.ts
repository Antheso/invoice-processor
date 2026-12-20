import type { NewLedgerEntry } from "@invoice-processor/core";
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { closedPortUrl, companyA, companyB, seededStore, testApp } from "../test-helpers.ts";
import { createHttpAccountingClient } from "./http-client.ts";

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

/** The app listening on an ephemeral local port: real HTTP, no `inject`. */
let app: FastifyInstance;
let baseUrl: string;
beforeEach(async () => {
  app = testApp(seededStore());
  const address = await app.listen({ port: 0, host: "127.0.0.1" });
  baseUrl = `${address}/mock-erp`;
});
afterEach(() => app.close());

describe("createHttpAccountingClient", () => {
  it("posts the entry for the company and returns what the ERP stored", async () => {
    const client = createHttpAccountingClient(baseUrl);

    const result = await client.postEntry(companyB.id, entry);

    expect(result).toEqual({
      ok: true,
      entry: {
        ...entry,
        id: expect.any(String),
        companyId: companyB.id,
        postedAt: expect.any(String),
      },
    });
    const listB = await app.inject({
      method: "GET",
      url: "/mock-erp/entries",
      headers: { "x-company-id": companyB.id },
    });
    expect(listB.json().entries).toHaveLength(1);
  });

  it("reports a 409 as a duplicate", async () => {
    const client = createHttpAccountingClient(baseUrl);
    await client.postEntry(companyA.id, entry);

    expect(await client.postEntry(companyA.id, { ...entry, invoiceId: "invoice-2" })).toEqual({
      ok: false,
      error: "duplicate",
      message: "Duplicate entry: invoice INV-1 from supplier LT123456715 is already in the ledger.",
    });
  });

  it("reports another error response as rejected, with the status and message", async () => {
    const client = createHttpAccountingClient(baseUrl);

    expect(await client.postEntry("company-unknown", entry)).toEqual({
      ok: false,
      error: "rejected",
      message: "HTTP 404: Unknown company: company-unknown",
    });
  });

  it("reports a closed port as unreachable", async () => {
    const url = await closedPortUrl();
    const client = createHttpAccountingClient(url);

    expect(await client.postEntry(companyA.id, entry)).toEqual({
      ok: false,
      error: "unreachable",
      message: expect.stringMatching(new RegExp(`^${url}/entries: .*ECONNREFUSED`)),
    });
  });
});
