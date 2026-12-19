import { afterEach, describe, expect, it } from "vitest";
import { companyA, companyB, makeInbox, seededStore, testApp } from "../test-helpers.ts";

const asCompany = (id: string) => ({ "x-company-id": id });

describe("tenant isolation", () => {
  let inbox: ReturnType<typeof makeInbox> | undefined;
  afterEach(() => inbox?.remove());

  it("API calls for one company never return or change the other's data", async () => {
    inbox = makeInbox(["INV-1", "INV-2"]);
    const store = seededStore();
    const app = testApp(store, { inboxDir: inbox.dir });

    const runA = await app.inject({
      method: "POST",
      url: "/api/pipeline/run",
      headers: asCompany(companyA.id),
    });
    expect(runA.json().processed).toHaveLength(2);

    // B sees none of A's invoices, with or without a status filter.
    for (const url of ["/api/invoices", "/api/invoices?status=posted"]) {
      const listB = await app.inject({ method: "GET", url, headers: asCompany(companyB.id) });
      expect(listB.json().invoices, url).toEqual([]);
    }
    expect(store.listInvoices(companyB.id)).toEqual([]);

    // B's run over the same inbox processes the files for B only: A's
    // hashes don't make them "already processed" for B.
    const runB = await app.inject({
      method: "POST",
      url: "/api/pipeline/run",
      headers: asCompany(companyB.id),
    });
    expect(runB.json().processed).toHaveLength(2);

    const listA = await app.inject({ method: "GET", url: "/api/invoices" });
    const idsA = listA.json().invoices.map((i: { id: string }) => i.id);
    const listB = await app.inject({
      method: "GET",
      url: "/api/invoices",
      headers: asCompany(companyB.id),
    });
    const idsB = listB.json().invoices.map((i: { id: string }) => i.id);
    expect(idsA).toEqual(runA.json().processed.map((p: { invoiceId: string }) => p.invoiceId));
    expect(idsB).toEqual(runB.json().processed.map((p: { invoiceId: string }) => p.invoiceId));
    expect(idsA.filter((id: string) => idsB.includes(id))).toEqual([]);
  });
});
