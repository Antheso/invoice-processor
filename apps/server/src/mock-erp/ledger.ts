/**
 * The mock ERP's own data: its ledger. It stands in for a separate system,
 * so it is kept apart from the invoice store: its own table and schema,
 * created here rather than in core's migrations, and nothing here reads our
 * invoices. It may share the store's SQLite file (`pnpm run reset` then
 * clears it too).
 */
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import {
  LedgerEntrySchema,
  NewLedgerEntrySchema,
  normalizeInvoiceNumber,
  normalizeVatNumber,
  type LedgerEntry,
  type NewLedgerEntry,
} from "@invoice-processor/core";

export type Ledger = {
  /** Records the entry for the company; `null` when it is a duplicate. */
  createEntry(companyId: string, entry: NewLedgerEntry): LedgerEntry | null;
  /** The company's entries, oldest first. */
  listEntries(companyId: string): LedgerEntry[];
  close(): void;
};

// The duplicate key columns hold the normalized supplier VAT number ('' when
// missing, so a missing one still collides) and invoice number, the same
// normalization as the `duplicate` rule.
const SCHEMA = `
  CREATE TABLE IF NOT EXISTS ledger_entries (
    companyId TEXT NOT NULL,
    id TEXT NOT NULL,
    invoiceId TEXT NOT NULL,
    supplierId TEXT,
    supplierName TEXT,
    supplierVatNumber TEXT,
    invoiceNumber TEXT NOT NULL,
    netTotal INTEGER NOT NULL,
    vatTotal INTEGER NOT NULL,
    grossTotal INTEGER NOT NULL,
    postedAt TEXT NOT NULL,
    supplierVatKey TEXT NOT NULL,
    invoiceNumberKey TEXT NOT NULL,
    PRIMARY KEY (companyId, id),
    UNIQUE (companyId, supplierVatKey, invoiceNumberKey)
  );
`;

const COLUMNS =
  "companyId, id, invoiceId, supplierId, supplierName, supplierVatNumber, invoiceNumber, " +
  "netTotal, vatTotal, grossTotal, postedAt";

function isUniqueViolation(error: unknown): boolean {
  return error instanceof Error && /UNIQUE constraint failed: .*supplierVatKey/.test(error.message);
}

/** Opens (creating if needed) the ledger at a file path, or `:memory:`. */
export function openLedger(location: string): Ledger {
  const db = new DatabaseSync(location);
  db.exec("PRAGMA busy_timeout = 5000");
  db.exec(SCHEMA);

  return {
    createEntry(companyId, input) {
      const entry = LedgerEntrySchema.parse({
        ...NewLedgerEntrySchema.parse(input),
        id: randomUUID(),
        companyId,
        postedAt: new Date().toISOString(),
      });
      try {
        db.prepare(
          `INSERT INTO ledger_entries (${COLUMNS}, supplierVatKey, invoiceNumberKey)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).run(
          companyId,
          entry.id,
          entry.invoiceId,
          entry.supplierId,
          entry.supplierName,
          entry.supplierVatNumber,
          entry.invoiceNumber,
          entry.netTotal,
          entry.vatTotal,
          entry.grossTotal,
          entry.postedAt,
          normalizeVatNumber(entry.supplierVatNumber) ?? "",
          normalizeInvoiceNumber(entry.invoiceNumber) ?? "",
        );
      } catch (error) {
        if (isUniqueViolation(error)) return null;
        throw error;
      }
      return entry;
    },

    listEntries(companyId) {
      return db
        .prepare(`SELECT ${COLUMNS} FROM ledger_entries WHERE companyId = ? ORDER BY rowid`)
        .all(companyId)
        .map((row) => LedgerEntrySchema.parse(row));
    },

    close() {
      db.close();
    },
  };
}
