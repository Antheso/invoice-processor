/** Test helpers: an app over an in-memory store, a stub extractor and a temp inbox. */
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { Company, Extractor, InvoiceFields } from "@invoice-processor/core";
import { openStore, type Store } from "@invoice-processor/core/store";
import { buildApp, type AppDeps } from "./app.ts";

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

/**
 * The app over a shared store (requests don't close it) with company A as
 * the default company.
 */
export function testApp(store: Store, overrides: Partial<AppDeps> = {}) {
  return buildApp({
    openStore: () => ({ ...store, close() {} }),
    defaultCompanyId: companyA.id,
    inboxDir: overrides.inboxDir ?? "/nonexistent-inbox",
    createExtractor: () => stubExtractor(companyA),
    ...overrides,
  });
}
