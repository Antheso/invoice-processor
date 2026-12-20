import { describe, expect, it } from "vitest";
import {
  postInvoice,
  type AccountingClient,
  type LedgerEntry,
  type NewLedgerEntry,
  type PostingResult,
} from "./accounting.ts";
import type { InvoiceFields } from "./invoice.ts";

const fields: InvoiceFields = {
  supplierName: "UAB Supplier",
  supplierVatNumber: "lt 123456715",
  buyerName: "UAB A",
  buyerVatNumber: "LT100000000011",
  invoiceNumber: "INV-1",
  issueDate: "2026-01-15",
  dueDate: null,
  currency: "EUR",
  lineItems: [],
  netTotal: 10000,
  vatTotal: 2100,
  grossTotal: 12100,
};
const suppliers = [
  {
    id: "supplier-1",
    companyId: "company-a",
    name: "UAB Supplier",
    vatNumber: "LT123456715",
    country: "LT",
    address: "Example g. 1, Vilnius",
  },
];
const invoice = { companyId: "company-a", id: "invoice-1", fields };

/** A client that answers every posting with `result` and records what it was sent. */
function stubClient(result: (entry: NewLedgerEntry) => PostingResult | Promise<PostingResult>) {
  const posted: Array<{ companyId: string; entry: NewLedgerEntry }> = [];
  const client: AccountingClient = {
    async postEntry(companyId, entry) {
      posted.push({ companyId, entry });
      return result(entry);
    },
  };
  return { client, posted };
}

describe("postInvoice", () => {
  it("posts the invoice's supplier, number and amounts for its company", async () => {
    const { client, posted } = stubClient((entry) => ({
      ok: true,
      entry: {
        ...entry,
        id: "entry-1",
        companyId: "company-a",
        postedAt: "2026-01-20T10:00:00.000Z",
      },
    }));

    const outcome = await postInvoice(client, invoice, suppliers);

    expect(posted).toEqual([
      {
        companyId: "company-a",
        entry: {
          invoiceId: "invoice-1",
          supplierId: "supplier-1",
          supplierName: "UAB Supplier",
          supplierVatNumber: "lt 123456715",
          invoiceNumber: "INV-1",
          netTotal: 10000,
          vatTotal: 2100,
          grossTotal: 12100,
        },
      },
    ]);
    expect(outcome).toEqual({
      status: "posted",
      entry: expect.objectContaining({ id: "entry-1", invoiceId: "invoice-1" }) as LedgerEntry,
    });
  });

  it("posts an unknown supplier without a supplier id", async () => {
    const { client, posted } = stubClient((entry) => ({
      ok: true,
      entry: { ...entry, id: "e", companyId: "company-a", postedAt: "2026-01-20T10:00:00.000Z" },
    }));

    await postInvoice(client, invoice, []);

    expect(posted[0]?.entry.supplierId).toBeNull();
  });

  it.each([
    [
      { ok: false, error: "duplicate", message: "Duplicate entry" },
      "The ERP refused the posting as a duplicate: it already has invoice INV-1 from supplier LT123456715.",
    ],
    [
      { ok: false, error: "rejected", message: "HTTP 500: Internal server error" },
      "The ERP rejected the posting: HTTP 500: Internal server error",
    ],
    [
      { ok: false, error: "unreachable", message: "connect ECONNREFUSED 127.0.0.1:3000" },
      "The ERP could not be reached (connect ECONNREFUSED 127.0.0.1:3000). Is the server running?",
    ],
  ] as const)("flags posting_failed when the client answers %o", async (result, reason) => {
    const { client } = stubClient(() => result);

    expect(await postInvoice(client, invoice, suppliers)).toEqual({
      status: "flagged",
      flag: { code: "posting_failed", severity: "hard", reason },
    });
  });

  it("flags posting_failed when the client throws", async () => {
    const { client } = stubClient(() => {
      throw new Error("boom");
    });

    expect(await postInvoice(client, invoice, suppliers)).toEqual({
      status: "flagged",
      flag: {
        code: "posting_failed",
        severity: "hard",
        reason: "The ERP rejected the posting: boom",
      },
    });
  });

  it("doesn't post an invoice without a number or amounts", async () => {
    const { client, posted } = stubClient(() => {
      throw new Error("not called");
    });

    const outcome = await postInvoice(
      client,
      { ...invoice, fields: { ...fields, invoiceNumber: null, netTotal: null } },
      suppliers,
    );

    expect(posted).toEqual([]);
    expect(outcome).toEqual({
      status: "flagged",
      flag: {
        code: "posting_failed",
        severity: "hard",
        reason: "Not posted: the invoice has no invoice number, net total.",
      },
    });
  });
});
