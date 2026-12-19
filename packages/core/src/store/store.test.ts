import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { InvoiceFields } from "../invoice.ts";
import { DatabaseSync } from "node:sqlite";
import { openStore, type NewInvoice, type Store } from "./index.ts";
import { MIGRATIONS } from "./migrations.ts";

const companyA = { id: "company-a", name: "UAB A", vatNumber: "LT100000000011" };
const companyB = { id: "company-b", name: "UAB B", vatNumber: "LT100000000022" };

const fields: InvoiceFields = {
  supplierName: "UAB Supplier",
  supplierVatNumber: "LT123456715",
  buyerName: "UAB A",
  buyerVatNumber: "LT100000000011",
  invoiceNumber: "INV-1",
  issueDate: "2026-01-15",
  dueDate: null,
  currency: "EUR",
  lineItems: [
    {
      description: "Desk",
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

const extraction = {
  rawOutput: '{"invoiceNumber":"INV-1"}',
  metadata: { model: "claude-test", promptVersion: "1", timestamp: "2026-01-20T10:00:00.000Z" },
};

function newInvoice(overrides: Partial<NewInvoice> = {}): NewInvoice {
  return {
    fileName: "inv-001.pdf",
    sha256: "a".repeat(64),
    fields,
    status: "posted",
    flags: [],
    extraction,
    ...overrides,
  };
}

let store: Store;
let dir: string | undefined;
afterEach(() => {
  store?.close();
  if (dir) rmSync(dir, { recursive: true, force: true });
  dir = undefined;
});

describe("store", () => {
  it("keeps one company's invoices invisible to another", () => {
    store = openStore(":memory:");
    store.saveCompany(companyA);
    store.saveCompany(companyB);
    const saved = store.insertInvoice(companyA.id, newInvoice());

    expect(store.listInvoices(companyA.id)).toEqual([saved]);
    expect(store.listInvoices(companyB.id)).toEqual([]);
    expect(store.getInvoice(companyB.id, saved.id)).toBeNull();
    expect(store.getExtraction(companyB.id, saved.id)).toBeNull();
    expect(store.hasProcessedHash(companyB.id, saved.sha256)).toBe(false);
  });

  it("keeps one company's suppliers invisible to another", () => {
    store = openStore(":memory:");
    store.saveCompany(companyA);
    store.saveCompany(companyB);
    const supplier = {
      id: "supplier-1",
      companyId: companyA.id,
      name: "UAB Supplier",
      vatNumber: "LT123456715",
      country: "LT",
      address: "Vilnius",
    };
    store.saveSuppliers(companyA.id, [supplier]);

    expect(store.listSuppliers(companyA.id)).toEqual([supplier]);
    expect(store.listSuppliers(companyB.id)).toEqual([]);
    expect(store.getCompany(companyA.id)).toEqual(companyA);
  });

  it("refuses to save a supplier under another company", () => {
    store = openStore(":memory:");
    store.saveCompany(companyA);
    store.saveCompany(companyB);
    const supplier = {
      id: "supplier-1",
      companyId: companyB.id,
      name: "UAB Supplier",
      vatNumber: "LT123456715",
      country: "LT",
      address: "Vilnius",
    };
    expect(() => store.saveSuppliers(companyA.id, [supplier])).toThrow(/company/);
  });

  it("stores the invoice fields, flags and status, and the original extraction separately", () => {
    store = openStore(":memory:");
    store.saveCompany(companyA);
    const flags = [
      { code: "missing_required_field" as const, severity: "hard" as const, reason: "Missing x." },
    ];
    const saved = store.insertInvoice(
      companyA.id,
      newInvoice({ status: "flagged", flags, fields: { ...fields, invoiceNumber: null } }),
    );

    expect(store.getInvoice(companyA.id, saved.id)).toEqual({
      id: saved.id,
      companyId: companyA.id,
      fileName: "inv-001.pdf",
      sha256: "a".repeat(64),
      fields: { ...fields, invoiceNumber: null },
      status: "flagged",
      flags,
      createdAt: expect.any(String),
    });
    expect(store.getExtraction(companyA.id, saved.id)).toEqual(extraction);
  });

  it("stores an invoice whose extraction failed without fields", () => {
    store = openStore(":memory:");
    store.saveCompany(companyA);
    const flag = { code: "extraction_failed" as const, severity: "hard" as const, reason: "API" };
    const saved = store.insertInvoice(
      companyA.id,
      newInvoice({
        fields: null,
        status: "flagged",
        flags: [flag],
        extraction: { ...extraction, rawOutput: null },
      }),
    );
    expect(store.getInvoice(companyA.id, saved.id)?.fields).toBeNull();
    expect(store.getExtraction(companyA.id, saved.id)?.rawOutput).toBeNull();
  });

  it("knows which file hashes were processed for a company and rejects repeats", () => {
    store = openStore(":memory:");
    store.saveCompany(companyA);
    store.saveCompany(companyB);
    expect(store.hasProcessedHash(companyA.id, "a".repeat(64))).toBe(false);
    store.insertInvoice(companyA.id, newInvoice());

    expect(store.hasProcessedHash(companyA.id, "a".repeat(64))).toBe(true);
    expect(() => store.insertInvoice(companyA.id, newInvoice())).toThrow();
    // The same file may still be processed for another company.
    expect(() => store.insertInvoice(companyB.id, newInvoice())).not.toThrow();
  });

  it("lists invoices in insertion order", () => {
    store = openStore(":memory:");
    store.saveCompany(companyA);
    store.insertInvoice(companyA.id, newInvoice({ fileName: "b.pdf", sha256: "b".repeat(64) }));
    store.insertInvoice(companyA.id, newInvoice({ fileName: "a.pdf", sha256: "c".repeat(64) }));
    expect(store.listInvoices(companyA.id).map((invoice) => invoice.fileName)).toEqual([
      "b.pdf",
      "a.pdf",
    ]);
  });

  it("persists to a file and reopens with the same data", () => {
    dir = mkdtempSync(path.join(tmpdir(), "store-"));
    const file = path.join(dir, "test.db");
    store = openStore(file);
    store.saveCompany(companyA);
    const saved = store.insertInvoice(companyA.id, newInvoice());
    store.close();

    store = openStore(file);
    expect(store.listInvoices(companyA.id)).toEqual([saved]);
  });

  it("flags an invoice left `ready` by an older version for review, as not posted", () => {
    dir = mkdtempSync(path.join(tmpdir(), "store-"));
    const file = path.join(dir, "old.db");
    const old = new DatabaseSync(file);
    old.exec(MIGRATIONS[0]!);
    old.exec("PRAGMA user_version = 1");
    old
      .prepare("INSERT INTO companies VALUES (?, ?, ?)")
      .run(companyA.id, "UAB A", companyA.vatNumber);
    old
      .prepare(
        `INSERT INTO invoices (companyId, id, fileName, sha256, fields, status, flags, createdAt)
         VALUES (?, 'old-1', 'inv-001.pdf', ?, ?, 'ready', '[]', '2026-01-20T10:00:00.000Z')`,
      )
      .run(companyA.id, "a".repeat(64), JSON.stringify(fields));
    old.close();

    store = openStore(file);

    expect(store.getInvoice(companyA.id, "old-1")).toMatchObject({
      status: "flagged",
      flags: [
        {
          code: "posting_failed",
          severity: "hard",
          reason: "Not posted: processed before posting existed. Approve it to post it.",
        },
      ],
    });
  });

  it("updates an invoice's status and flags and appends review events, scoped by company", () => {
    store = openStore(":memory:");
    store.saveCompany(companyA);
    store.saveCompany(companyB);
    const saved = store.insertInvoice(
      companyA.id,
      newInvoice({
        status: "flagged",
        flags: [{ code: "unknown_supplier", severity: "soft", reason: "Unknown" }],
      }),
    );

    expect(
      store.updateInvoice(
        companyB.id,
        saved.id,
        { status: "rejected" },
        {
          type: "rejected",
          reason: "Not ours",
          at: "2026-01-21T10:00:00.000Z",
        },
      ),
    ).toBeNull();
    expect(store.getInvoice(companyA.id, saved.id)?.status).toBe("flagged");
    expect(store.listReviewEvents(companyA.id, saved.id)).toEqual([]);

    const updated = store.updateInvoice(
      companyA.id,
      saved.id,
      { status: "posted" },
      {
        type: "approved",
        overrideReason: "Known supplier, new VAT number",
        outcome: "posted",
        at: "2026-01-21T10:00:00.000Z",
      },
    );

    expect(updated).toEqual({ ...saved, status: "posted" });
    expect(store.getInvoice(companyA.id, saved.id)).toEqual(updated);
    expect(store.listReviewEvents(companyA.id, saved.id)).toEqual([
      {
        type: "approved",
        overrideReason: "Known supplier, new VAT number",
        outcome: "posted",
        at: "2026-01-21T10:00:00.000Z",
      },
    ]);
    expect(store.listReviewEvents(companyB.id, saved.id)).toEqual([]);
    // The original extraction is untouched.
    expect(store.getExtraction(companyA.id, saved.id)).toEqual(extraction);
  });

  it("replaces fields and flags on update", () => {
    store = openStore(":memory:");
    store.saveCompany(companyA);
    const saved = store.insertInvoice(companyA.id, newInvoice({ status: "flagged" }));
    const flags = [{ code: "posting_failed", severity: "hard", reason: "Down" }] as const;

    const updated = store.updateInvoice(companyA.id, saved.id, {
      fields: { ...fields, invoiceNumber: "INV-2" },
      flags: [...flags],
    });

    expect(updated).toMatchObject({ status: "flagged", flags, fields: { invoiceNumber: "INV-2" } });
    expect(store.listReviewEvents(companyA.id, saved.id)).toEqual([]);
  });
});
