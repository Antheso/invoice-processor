import type { DatabaseSync } from "node:sqlite";

/**
 * The schema, as an append-only list of migrations. The database's
 * `PRAGMA user_version` records how many have run; opening a store runs the
 * rest. To change the schema, append a migration: never edit one that has
 * shipped. Every table has a `companyId`.
 */
export const MIGRATIONS: readonly string[] = [
  `
  CREATE TABLE companies (
    companyId TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    vatNumber TEXT NOT NULL
  );

  CREATE TABLE suppliers (
    companyId TEXT NOT NULL REFERENCES companies (companyId),
    id TEXT NOT NULL,
    name TEXT NOT NULL,
    vatNumber TEXT NOT NULL,
    country TEXT NOT NULL,
    address TEXT NOT NULL,
    PRIMARY KEY (companyId, id)
  );

  CREATE TABLE invoices (
    companyId TEXT NOT NULL REFERENCES companies (companyId),
    id TEXT PRIMARY KEY,
    fileName TEXT NOT NULL,
    sha256 TEXT NOT NULL,
    -- Normalized fields as JSON; NULL when extraction failed.
    fields TEXT,
    status TEXT NOT NULL,
    -- Flags as a JSON array of { code, severity, reason }.
    flags TEXT NOT NULL,
    createdAt TEXT NOT NULL,
    UNIQUE (companyId, sha256),
    UNIQUE (companyId, id)
  );

  -- The original extraction, kept apart from the (editable) invoice fields.
  CREATE TABLE extractions (
    companyId TEXT NOT NULL,
    invoiceId TEXT NOT NULL,
    rawOutput TEXT,
    model TEXT NOT NULL,
    promptVersion TEXT NOT NULL,
    timestamp TEXT NOT NULL,
    PRIMARY KEY (companyId, invoiceId),
    FOREIGN KEY (companyId, invoiceId) REFERENCES invoices (companyId, id)
  );

  CREATE TRIGGER extractions_never_updated BEFORE UPDATE ON extractions
  BEGIN
    SELECT RAISE(ABORT, 'the original extraction is never overwritten');
  END;
  `,
  // The interim \`ready\` status is gone: invoices are posted by the pipeline.
  // One left from before posting existed waits for review, flagged
  // \`posting_failed\`, and is posted when approved.
  `
  UPDATE invoices
  SET status = 'flagged',
      flags = json_insert(flags, '$[#]', json_object(
        'code', 'posting_failed',
        'severity', 'hard',
        'reason', 'Not posted: processed before posting existed. Approve it to post it.'))
  WHERE status = 'ready';
  `,
  // The review history: append-only, one row per reviewer action. \`event\`
  // holds the action as JSON without its timestamp (see ReviewEventSchema),
  // so new kinds of actions (e.g. field corrections) need no migration.
  `
  CREATE TABLE review_events (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    companyId TEXT NOT NULL,
    invoiceId TEXT NOT NULL,
    at TEXT NOT NULL,
    event TEXT NOT NULL,
    FOREIGN KEY (companyId, invoiceId) REFERENCES invoices (companyId, id)
  );

  CREATE INDEX review_events_by_invoice ON review_events (companyId, invoiceId);

  CREATE TRIGGER review_events_never_updated BEFORE UPDATE ON review_events
  BEGIN
    SELECT RAISE(ABORT, 'review events are append-only');
  END;

  CREATE TRIGGER review_events_never_deleted BEFORE DELETE ON review_events
  BEGIN
    SELECT RAISE(ABORT, 'review events are append-only');
  END;
  `,
];

/** Runs `work` in a transaction, rolling back if it throws. */
export function inTransaction<T>(db: DatabaseSync, work: () => T): T {
  db.exec("BEGIN");
  try {
    const result = work();
    db.exec("COMMIT");
    return result;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

/** Brings the database's schema up to date. */
export function migrate(db: DatabaseSync): void {
  const row = db.prepare("PRAGMA user_version").get() as { user_version: number };
  for (let version = row.user_version; version < MIGRATIONS.length; version++) {
    inTransaction(db, () => {
      db.exec(MIGRATIONS[version]!);
      db.exec(`PRAGMA user_version = ${version + 1}`);
    });
  }
}
