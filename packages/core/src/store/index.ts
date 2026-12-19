import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { CompanySchema, SupplierSchema, type Company, type Supplier } from "../company.ts";
import { ExtractionMetadataSchema } from "../extraction/extractor.ts";
import { FlagSchema } from "../flags.ts";
import { InvoiceFieldsSchema, InvoiceStatusSchema } from "../invoice.ts";
import { migrate } from "./migrations.ts";

/** A stored invoice. */
export const InvoiceSchema = z.object({
  id: z.string(),
  companyId: z.string(),
  fileName: z.string(),
  /** SHA-256 of the PDF bytes, hex. */
  sha256: z.string(),
  /** The normalized fields; `null` when extraction failed. */
  fields: InvoiceFieldsSchema.nullable(),
  status: InvoiceStatusSchema,
  flags: z.array(FlagSchema),
  /** When the pipeline stored it, as an ISO 8601 timestamp. */
  createdAt: z.iso.datetime(),
});
export type Invoice = z.infer<typeof InvoiceSchema>;

/** The original extraction of an invoice, as the extractor returned it. */
export const StoredExtractionSchema = z.object({
  rawOutput: z.string().nullable(),
  metadata: ExtractionMetadataSchema,
});
export type StoredExtraction = z.infer<typeof StoredExtractionSchema>;

export type NewInvoice = Omit<Invoice, "id" | "companyId" | "createdAt"> & {
  extraction: StoredExtraction;
};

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
  migrate(db);

  const transaction = <T>(work: () => T): T => {
    db.exec("BEGIN");
    try {
      const result = work();
      db.exec("COMMIT");
      return result;
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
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
      const { extraction, ...rest } = invoice;
      const stored = InvoiceSchema.parse({
        ...rest,
        id: randomUUID(),
        companyId,
        createdAt: new Date().toISOString(),
      });
      const original = StoredExtractionSchema.parse(extraction);
      transaction(() => {
        db.prepare(
          `INSERT INTO invoices (${INVOICE_COLUMNS}, seq)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, (SELECT COALESCE(MAX(seq), 0) + 1 FROM invoices))`,
        ).run(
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

    getInvoice(companyId, invoiceId) {
      const row = db
        .prepare(`SELECT ${INVOICE_COLUMNS} FROM invoices WHERE companyId = ? AND id = ?`)
        .get(companyId, invoiceId);
      return row ? toInvoice(row) : null;
    },

    listInvoices(companyId) {
      return db
        .prepare(`SELECT ${INVOICE_COLUMNS} FROM invoices WHERE companyId = ? ORDER BY seq`)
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

    close() {
      db.close();
    },
  };
}
