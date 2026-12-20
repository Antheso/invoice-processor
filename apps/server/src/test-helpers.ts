/** Test helpers: an app over an in-memory store, a stub extractor and a temp inbox. */
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import type { Company, Extractor, InvoiceFields } from "@invoice-processor/core";
import { openStore, type Store } from "@invoice-processor/core/store";
import type { FastifyInstance } from "fastify";
import { buildApp, type AppDeps } from "./app.ts";
import { createHttpAccountingClient } from "./mock-erp/http-client.ts";
import { openLedger } from "./mock-erp/ledger.ts";

export const companyA: Company = { id: "company-a", name: "UAB A", vatNumber: "LT100000000011" };
export const companyB: Company = { id: "company-b", name: "UAB B", vatNumber: "LT100000000022" };

/** Consistent fields of an invoice to `buyer` from a known supplier. */
export function fieldsFor(buyer: Company, invoiceNumber: string): InvoiceFields {
  return {
    supplierName: "UAB Supplier",
    supplierVatNumber: "LT123456715",
    buyerName: buyer.name,
    buyerVatNumber: buyer.vatNumber,
    invoiceNumber,
    issueDate: "2026-01-15",
    dueDate: null,
    currency: "EUR",
    lineItems: [
      {
        description: "Chairs",
        quantity: 1,
        unitPrice: 10000,
        net: 10000,
        vatRate: 21,
        vatAmount: 2100,
      },
    ],
    netTotal: 10000,
    vatTotal: 2100,
    grossTotal: 12100,
  };
}

const metadata = { model: "stub", promptVersion: "test", timestamp: "2026-01-20T10:00:00.000Z" };

/** A stub extractor that reads the invoice number from the PDF bytes ("%PDF-<number>"). */
export function stubExtractor(buyer: Company): Extractor {
  return {
    async extract(pdf) {
      const invoiceNumber = Buffer.from(pdf).toString().replace("%PDF-", "");
      const fields = fieldsFor(buyer, invoiceNumber);
      return { ok: true, fields, rawOutput: JSON.stringify(fields), metadata };
    },
  };
}

/** A store with both companies and the supplier seeded. */
export function seededStore(): Store {
  const store = openStore(":memory:");
  for (const company of [companyA, companyB]) {
    store.saveCompany(company);
    store.saveSuppliers(company.id, [
      {
        id: "supplier-1",
        companyId: company.id,
        name: "UAB Supplier",
        vatNumber: "LT123456715",
        country: "LT",
        address: "Example g. 1, Vilnius",
      },
    ]);
  }
  return store;
}

/** A temp inbox holding one PDF per invoice number. */
export function makeInbox(invoiceNumbers: readonly string[]): {
  dir: string;
  remove(): void;
} {
  const dir = mkdtempSync(path.join(tmpdir(), "inbox-"));
  for (const number of invoiceNumbers) {
    writeFileSync(path.join(dir, `${number}.pdf`), `%PDF-${number}`);
  }
  return { dir, remove: () => rmSync(dir, { recursive: true, force: true }) };
}

/** A `fetch` that sends requests to `app` in-process, through `inject`. */
export function injectFetch(app: FastifyInstance): typeof fetch {
  return async (input, init) => {
    const url = new URL(String(input));
    const response = await app.inject({
      method: (init?.method ?? "GET") as "GET",
      url: url.pathname + url.search,
      headers: Object.fromEntries(new Headers(init?.headers).entries()),
      payload: typeof init?.body === "string" ? init.body : undefined,
    });
    return new Response(response.body, {
      status: response.statusCode,
      headers: response.headers as Record<string, string>,
    });
  };
}

/**
 * The app over a shared store and ledger (requests don't close them) with
 * company A as the default company. Pipeline runs post to the app's own mock
 * ERP over (injected) HTTP.
 */
export function testApp(store: Store, overrides: Partial<AppDeps> = {}) {
  const ledger = openLedger(":memory:");
  const app: FastifyInstance = buildApp({
    openStore: () => ({ ...store, close() {} }),
    openLedger: () => ({ ...ledger, close() {} }),
    defaultCompanyId: companyA.id,
    inboxDir: overrides.inboxDir ?? "/nonexistent-inbox",
    createExtractor: () => stubExtractor(companyA),
    createAccountingClient: () =>
      createHttpAccountingClient("http://test.invalid/mock-erp", injectFetch(app)),
    ...overrides,
  });
  return app;
}

/** A local address with nothing listening on it. */
export async function closedPortUrl(): Promise<string> {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as { port: number };
  await new Promise((resolve) => server.close(resolve));
  return `http://127.0.0.1:${port}/mock-erp`;
}
