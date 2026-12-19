import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { CompanySchema, SupplierSchema, type Company, type Supplier } from "../company.ts";
import { StoredExtractionSchema, type StoredExtraction } from "../extraction/extractor.ts";
import { InvoiceSchema, type Invoice } from "../invoice.ts";
import { ReviewEventSchema, type ReviewEvent } from "../review.ts";
import { inTransaction, migrate } from "./migrations.ts";

export { InvoiceSchema, type Invoice } from "../invoice.ts";
export { StoredExtractionSchema, type StoredExtraction } from "../extraction/extractor.ts";

export type NewInvoice = Omit<Invoice, "id" | "companyId" | "createdAt"> & {
  /** The id to store it under (e.g. one already sent to the ERP); a new one by default. */
  id?: string;
  extraction: StoredExtraction;
};

/** What a review may change on an invoice; the rest (identity, extraction) stays. */
export type InvoiceChanges = Partial<Pick<Invoice, "fields" | "status" | "flags">>;

/**
 * The SQLite store. Every function takes the company it acts for and reads or
 * writes only that company's rows.
 */
export type Store = {
  saveCompany(company: Company): void;
  getCompany(companyId: string): Company | null;
  /** Inserts or updates the company's suppliers. */
  saveSuppliers(companyId: string, suppliers: readonly Supplier[]): void;
  listSuppliers(companyId: string): Supplier[];
  /** Whether a file with this SHA-256 was already processed for the company. */
  hasProcessedHash(companyId: string, sha256: string): boolean;
  /** Stores an invoice and its original extraction; fails on a repeated hash. */
  insertInvoice(companyId: string, invoice: NewInvoice): Invoice;
  getInvoice(companyId: string, invoiceId: string): Invoice | null;
  /** The company's invoices, oldest first. */
  listInvoices(companyId: string): Invoice[];
  getExtraction(companyId: string, invoiceId: string): StoredExtraction | null;
  /**
   * Changes the invoice's fields, status and/or flags and, in the same
   * transaction, appends `event` to its review history. Returns the updated
   * invoice, or `null` when the company has no invoice with this id.
   */
  updateInvoice(
    companyId: string,
    invoiceId: string,
    changes: InvoiceChanges,
    event?: ReviewEvent,
  ): Invoice | null;
  /** The invoice's review history, oldest first. */
  listReviewEvents(companyId: string, invoiceId: string): ReviewEvent[];
  close(): void;
};

type Row = Record<string, unknown>;

function toInvoice(row: Row): Invoice {
  return InvoiceSchema.parse({
    id: row.id,
    companyId: row.companyId,
    fileName: row.fileName,
    sha256: row.sha256,
    fields: row.fields === null ? null : JSON.parse(String(row.fields)),
    status: row.status,
    flags: JSON.parse(String(row.flags)),
    createdAt: row.createdAt,
  });
}

const INVOICE_COLUMNS = "companyId, id, fileName, sha256, fields, status, flags, createdAt";

/** Opens (creating if needed) the store at a file path, or `:memory:`. */
export function openStore(location: string): Store {
  const db = new DatabaseSync(location);
  db.exec("PRAGMA foreign_keys = ON");
  // Several connections may be open at once (e.g. one per API request); wait
  // for a lock instead of failing.
  db.exec("PRAGMA busy_timeout = 5000");
  migrate(db);

  const transaction = <T>(work: () => T): T => inTransaction(db, work);
  const getInvoice = (companyId: string, invoiceId: string): Invoice | null => {
    const row = db
      .prepare(`SELECT ${INVOICE_COLUMNS} FROM invoices WHERE companyId = ? AND id = ?`)
      .get(companyId, invoiceId);
    return row ? toInvoice(row) : null;
  };

  return {
    saveCompany(company) {
      const { id, name, vatNumber } = CompanySchema.parse(company);
      db.prepare(
        `INSERT INTO companies (companyId, name, vatNumber) VALUES (?, ?, ?)
         ON CONFLICT (companyId) DO UPDATE SET name = excluded.name, vatNumber = excluded.vatNumber`,
      ).run(id, name, vatNumber);
    },

    getCompany(companyId) {
      const row = db
        .prepare("SELECT companyId, name, vatNumber FROM companies WHERE companyId = ?")
        .get(companyId);
      return row ? CompanySchema.parse({ ...row, id: row.companyId }) : null;
    },

    saveSuppliers(companyId, suppliers) {
      const upsert = db.prepare(
        `INSERT INTO suppliers (companyId, id, name, vatNumber, country, address)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT (companyId, id) DO UPDATE SET name = excluded.name,
           vatNumber = excluded.vatNumber, country = excluded.country, address = excluded.address`,
      );
      transaction(() => {
        for (const supplier of suppliers) {
          const s = SupplierSchema.parse(supplier);
          if (s.companyId !== companyId) {
            throw new Error(`Supplier ${s.id} belongs to company ${s.companyId}, not ${companyId}`);
          }
          upsert.run(companyId, s.id, s.name, s.vatNumber, s.country, s.address);
        }
      });
    },

    listSuppliers(companyId) {
      return db
        .prepare(
          `SELECT companyId, id, name, vatNumber, country, address FROM suppliers
           WHERE companyId = ? ORDER BY id`,
        )
        .all(companyId)
        .map((row) => SupplierSchema.parse(row));
    },

    hasProcessedHash(companyId, sha256) {
      return (
        db
          .prepare("SELECT 1 FROM invoices WHERE companyId = ? AND sha256 = ?")
          .get(companyId, sha256) !== undefined
      );
    },

    insertInvoice(companyId, invoice) {
      const { extraction, id, ...rest } = invoice;
      const stored = InvoiceSchema.parse({
        ...rest,
        id: id ?? randomUUID(),
        companyId,
        createdAt: new Date().toISOString(),
      });
      const original = StoredExtractionSchema.parse(extraction);
      transaction(() => {
        db.prepare(`INSERT INTO invoices (${INVOICE_COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(
          companyId,
          stored.id,
          stored.fileName,
          stored.sha256,
          stored.fields === null ? null : JSON.stringify(stored.fields),
          stored.status,
          JSON.stringify(stored.flags),
          stored.createdAt,
        );
        db.prepare(
          `INSERT INTO extractions (companyId, invoiceId, rawOutput, model, promptVersion, timestamp)
           VALUES (?, ?, ?, ?, ?, ?)`,
        ).run(
          companyId,
          stored.id,
          original.rawOutput,
          original.metadata.model,
          original.metadata.promptVersion,
          original.metadata.timestamp,
        );
      });
      return stored;
    },

    getInvoice,

    listInvoices(companyId) {
      return db
        .prepare(`SELECT ${INVOICE_COLUMNS} FROM invoices WHERE companyId = ? ORDER BY rowid`)
        .all(companyId)
        .map(toInvoice);
    },

    getExtraction(companyId, invoiceId) {
      const row = db
        .prepare(
          `SELECT rawOutput, model, promptVersion, timestamp FROM extractions
           WHERE companyId = ? AND invoiceId = ?`,
        )
        .get(companyId, invoiceId);
      if (!row) return null;
      return StoredExtractionSchema.parse({
        rawOutput: row.rawOutput,
        metadata: { model: row.model, promptVersion: row.promptVersion, timestamp: row.timestamp },
      });
    },

    updateInvoice(companyId, invoiceId, changes, event) {
      return transaction(() => {
        const current = getInvoice(companyId, invoiceId);
        if (!current) return null;
        const updated = InvoiceSchema.parse({ ...current, ...changes });
        db.prepare(
          "UPDATE invoices SET fields = ?, status = ?, flags = ? WHERE companyId = ? AND id = ?",
        ).run(
          updated.fields === null ? null : JSON.stringify(updated.fields),
          updated.status,
          JSON.stringify(updated.flags),
          companyId,
          invoiceId,
        );
        if (event) {
          const { at, ...rest } = ReviewEventSchema.parse(event);
          db.prepare(
            "INSERT INTO review_events (companyId, invoiceId, at, event) VALUES (?, ?, ?, ?)",
          ).run(companyId, invoiceId, at, JSON.stringify(rest));
        }
        return updated;
      });
    },

    listReviewEvents(companyId, invoiceId) {
      return db
        .prepare(
          `SELECT at, event FROM review_events WHERE companyId = ? AND invoiceId = ?
           ORDER BY seq`,
        )
        .all(companyId, invoiceId)
        .map((row) => ReviewEventSchema.parse({ ...JSON.parse(String(row.event)), at: row.at }));
    },

    close() {
      db.close();
    },
  };
}
