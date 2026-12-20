import type { Invoice, InvoiceFields } from "../invoice.ts";
import type { RuleContext } from "./index.ts";

/** Shared test data for the rule tests: a consistent invoice and its context. */

export const company = { id: "company-a", name: "UAB Buyer", vatNumber: "LT100009876512" };

export const supplier = {
  id: "supplier-1",
  companyId: company.id,
  name: "UAB Example",
  vatNumber: "LT123456715",
  country: "LT",
  address: "Example g. 1, Vilnius",
};

/** Two lines at 21 %: 100.00 € (VAT 21.00 €) and 19.90 € (VAT 4.18 €, exactly 4.179). */
export const invoice: InvoiceFields = {
  supplierName: supplier.name,
  supplierVatNumber: supplier.vatNumber,
  buyerName: company.name,
  buyerVatNumber: company.vatNumber,
  invoiceNumber: "INV-1",
  issueDate: "2026-01-15",
  dueDate: "2026-02-15",
  currency: "EUR",
  lineItems: [
    {
      description: "Chairs",
      quantity: 4,
      unitPrice: 2500,
      net: 10000,
      vatRate: 21,
      vatAmount: 2100,
    },
    {
      description: "Delivery",
      quantity: 1,
      unitPrice: 1990,
      net: 1990,
      vatRate: 21,
      vatAmount: 418,
    },
  ],
  netTotal: 11990,
  vatTotal: 2518,
  grossTotal: 14508,
};

export const context: RuleContext = { company, suppliers: [supplier], existingInvoices: [] };

/** A stored invoice of the company with the given fields. */
export function stored(fields: InvoiceFields, overrides: Partial<Invoice> = {}): Invoice {
  return {
    id: "invoice-0",
    companyId: company.id,
    fileName: "inv-000.pdf",
    sha256: "0".repeat(64),
    fields,
    status: "posted",
    flags: [],
    createdAt: "2026-01-20T10:00:00.000Z",
    ...overrides,
  };
}
