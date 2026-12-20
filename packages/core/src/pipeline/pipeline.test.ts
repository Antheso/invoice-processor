import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { AccountingClient, NewLedgerEntry, PostingResult } from "../accounting.ts";
import type { ExtractionResult, Extractor } from "../extraction/extractor.ts";
import type { InvoiceFields } from "../invoice.ts";
import { rules, type Rule } from "../rules/index.ts";
import { openStore, type Store } from "../store/index.ts";
import { formatSummary, runPipeline } from "./run.ts";

const company = { id: "company-a", name: "UAB A", vatNumber: "LT100000000011" };
const metadata = {
  model: "claude-test",
  promptVersion: "1",
  timestamp: "2026-01-20T10:00:00.000Z",
};

function fieldsFor(invoiceNumber: string | null): InvoiceFields {
  return {
    supplierName: "UAB Supplier",
    supplierVatNumber: "LT123456715",
    buyerName: "UAB A",
    buyerVatNumber: company.vatNumber,
    invoiceNumber,
    issueDate: "2026-01-15",
    dueDate: null,
    currency: "EUR",
    lineItems: [],
    netTotal: 10000,
    vatTotal: 2100,
    grossTotal: 12100,
  };
}

/**
 * A stub extractor. Each test PDF's bytes are "%PDF-<key>"; the key picks the
 * result. Records the bytes it was given and how many calls overlapped.
 */
function stubExtractor(
  results: Record<string, ExtractionResult | Error>,
  delays: Record<string, number> = {},
) {
  const calls: string[] = [];
  let inFlight = 0;
  let maxInFlight = 0;
  const extractor: Extractor = {
    async extract(pdf) {
      const key = Buffer.from(pdf).toString().replace("%PDF-", "");
      calls.push(key);
      inFlight++;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise((resolve) => setTimeout(resolve, delays[key] ?? 1));
      inFlight--;
      const result = results[key];
      if (result === undefined) throw new Error(`no stub result for ${key}`);
      if (result instanceof Error) throw result;
      return result;
    },
  };
  return { extractor, calls, maxInFlight: () => maxInFlight };
}

const success = (invoiceNumber: string | null): ExtractionResult => ({
  ok: true,
  fields: fieldsFor(invoiceNumber),
  rawOutput: JSON.stringify({ invoiceNumber }),
  metadata,
});

/** An accounting client that records what it was sent; `answer` decides the result. */
function stubAccounting(answer: (entry: NewLedgerEntry) => PostingResult) {
  const posted: Array<{ companyId: string; entry: NewLedgerEntry }> = [];
  const client: AccountingClient = {
    async postEntry(companyId, entry) {
      posted.push({ companyId, entry });
      return answer(entry);
    },
  };
  return { client, posted };
}

const accepts = (entry: NewLedgerEntry): PostingResult => ({
  ok: true,
  entry: {
    ...entry,
    id: `entry-${entry.invoiceId}`,
    companyId: company.id,
    postedAt: metadata.timestamp,
  },
});

let inboxDir: string;
let store: Store;
let erp: ReturnType<typeof stubAccounting>;
let accounting: AccountingClient;
beforeEach(() => {
  erp = stubAccounting(accepts);
  accounting = erp.client;
  inboxDir = mkdtempSync(path.join(tmpdir(), "pipeline-"));
  store = openStore(":memory:");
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
});
afterEach(() => {
  store.close();
  rmSync(inboxDir, { recursive: true, force: true });
});

function addPdf(fileName: string, key: string) {
  writeFileSync(path.join(inboxDir, fileName), `%PDF-${key}`);
}

describe("runPipeline", () => {
  it("posts an invoice without flags and stores it as posted, with its original extraction", async () => {
    addPdf("inv-001.pdf", "one");
    const { extractor, calls } = stubExtractor({ one: success("INV-1") });

    const summary = await runPipeline({
      store,
      extractor,
      companyId: company.id,
      inboxDir,
      accounting,
    });

    const [invoice] = store.listInvoices(company.id);
    expect(invoice).toMatchObject({
      fileName: "inv-001.pdf",
      sha256: expect.stringMatching(/^[0-9a-f]{64}$/),
      fields: fieldsFor("INV-1"),
      status: "posted",
      flags: [],
    });
    expect(store.getExtraction(company.id, invoice!.id)).toEqual({
      rawOutput: '{"invoiceNumber":"INV-1"}',
      metadata,
    });
    expect(calls).toEqual(["one"]);
    expect(erp.posted).toEqual([
      {
        companyId: company.id,
        entry: expect.objectContaining({ invoiceId: invoice!.id, invoiceNumber: "INV-1" }),
      },
    ]);
    expect(summary).toEqual({
      processed: [{ fileName: "inv-001.pdf", invoiceId: invoice!.id, status: "posted", flags: [] }],
      skipped: [],
    });
  });

  it("flags an invoice the ERP refuses with posting_failed", async () => {
    addPdf("inv-001.pdf", "one");
    const { extractor } = stubExtractor({ one: success("INV-1") });
    accounting = stubAccounting(() => ({
      ok: false,
      error: "unreachable",
      message: "connect ECONNREFUSED",
    })).client;

    const summary = await runPipeline({
      store,
      extractor,
      companyId: company.id,
      inboxDir,
      accounting,
    });

    const [invoice] = store.listInvoices(company.id);
    const flag = {
      code: "posting_failed",
      severity: "hard",
      reason: "The ERP could not be reached (connect ECONNREFUSED). Is the server running?",
    };
    expect(invoice).toMatchObject({ status: "flagged", flags: [flag] });
    expect(summary.processed).toEqual([
      { fileName: "inv-001.pdf", invoiceId: invoice!.id, status: "flagged", flags: [flag] },
    ]);
  });

  it("doesn't post an invoice with flags", async () => {
    addPdf("inv-001.pdf", "one");
    const { extractor } = stubExtractor({ one: success(null) });

    await runPipeline({ store, extractor, companyId: company.id, inboxDir, accounting });

    expect(erp.posted).toEqual([]);
  });

  it("flags an invoice a rule objects to", async () => {
    addPdf("inv-001.pdf", "one");
    const { extractor } = stubExtractor({ one: success(null) });

    await runPipeline({ store, extractor, companyId: company.id, inboxDir, accounting });

    const [invoice] = store.listInvoices(company.id);
    expect(invoice?.status).toBe("flagged");
    expect(invoice?.flags.map((flag) => flag.code)).toEqual(["missing_required_field"]);
  });

  it("stores a failed extraction as a flagged invoice without fields", async () => {
    addPdf("inv-001.pdf", "bad");
    const flag = {
      code: "extraction_invalid" as const,
      severity: "hard" as const,
      reason: "Output failed the schema twice.",
    };
    const { extractor } = stubExtractor({
      bad: { ok: false, flag, rawOutput: "{oops", metadata },
    });

    await runPipeline({ store, extractor, companyId: company.id, inboxDir, accounting });

    const [invoice] = store.listInvoices(company.id);
    expect(invoice).toMatchObject({ status: "flagged", flags: [flag], fields: null });
    expect(store.getExtraction(company.id, invoice!.id)).toEqual({ rawOutput: "{oops", metadata });
  });

  it("stores an extractor that throws as extraction_failed", async () => {
    addPdf("inv-001.pdf", "boom");
    const { extractor } = stubExtractor({ boom: new Error("socket hang up") });

    await runPipeline({ store, extractor, companyId: company.id, inboxDir, accounting });

    const [invoice] = store.listInvoices(company.id);
    expect(invoice?.status).toBe("flagged");
    expect(invoice?.flags).toEqual([
      expect.objectContaining({ code: "extraction_failed", severity: "hard" }),
    ]);
    expect(store.getExtraction(company.id, invoice!.id)?.rawOutput).toBeNull();
  });

  it("skips files already processed, so a second run creates nothing", async () => {
    addPdf("inv-001.pdf", "one");
    addPdf("inv-002.pdf", "two");
    const { extractor, calls } = stubExtractor({ one: success("INV-1"), two: success("INV-2") });
    await runPipeline({ store, extractor, companyId: company.id, inboxDir, accounting });

    const second = await runPipeline({
      store,
      extractor,
      companyId: company.id,
      inboxDir,
      accounting,
    });

    expect(store.listInvoices(company.id)).toHaveLength(2);
    expect(calls).toEqual(["one", "two"]);
    expect(second).toEqual({
      processed: [],
      skipped: [
        { fileName: "inv-001.pdf", reason: "already_processed" },
        { fileName: "inv-002.pdf", reason: "already_processed" },
      ],
    });
  });

  it("skips a file whose content repeats an earlier file of the same run", async () => {
    addPdf("inv-001.pdf", "one");
    addPdf("inv-001-copy.pdf", "one");
    const { extractor, calls } = stubExtractor({ one: success("INV-1") });

    const summary = await runPipeline({
      store,
      extractor,
      companyId: company.id,
      inboxDir,
      accounting,
    });

    expect(calls).toEqual(["one"]);
    expect(summary.processed.map((p) => p.fileName)).toEqual(["inv-001-copy.pdf"]);
    expect(summary.skipped).toEqual([{ fileName: "inv-001.pdf", reason: "already_processed" }]);
  });

  it("skips a file it can't read and still processes the rest", async () => {
    addPdf("inv-001.pdf", "one");
    addPdf("inv-002.pdf", "two");
    chmodSync(path.join(inboxDir, "inv-001.pdf"), 0o000);
    const { extractor } = stubExtractor({ two: success("INV-2") });

    const summary = await runPipeline({
      store,
      extractor,
      companyId: company.id,
      inboxDir,
      accounting,
    });

    expect(summary.skipped).toEqual([{ fileName: "inv-001.pdf", reason: "unreadable" }]);
    expect(summary.processed.map((file) => file.fileName)).toEqual(["inv-002.pdf"]);
  });

  it("stores invoices in file-name order even when extractions finish out of order", async () => {
    for (const n of ["3", "1", "2"]) addPdf(`inv-00${n}.pdf`, n);
    const { extractor } = stubExtractor(
      { "1": success("INV-1"), "2": success("INV-2"), "3": success("INV-3") },
      { "1": 30, "2": 15, "3": 1 },
    );

    await runPipeline({ store, extractor, companyId: company.id, inboxDir, accounting });

    expect(store.listInvoices(company.id).map((invoice) => invoice.fileName)).toEqual([
      "inv-001.pdf",
      "inv-002.pdf",
      "inv-003.pdf",
    ]);
  });

  it("gives each rule the invoices stored before it, in file-name order", async () => {
    for (const n of ["2", "1", "3"]) addPdf(`inv-00${n}.pdf`, n);
    const { extractor } = stubExtractor(
      { "1": success("INV-1"), "2": success("INV-2"), "3": success("INV-3") },
      { "1": 20, "2": 1, "3": 10 },
    );
    const seen: string[][] = [];
    const recordExisting: Rule = (_fields, context) => {
      seen.push(context.existingInvoices.map((invoice) => invoice.fileName));
      return [];
    };

    await runPipeline({
      store,
      extractor,
      companyId: company.id,
      inboxDir,
      accounting,
      rules: [...rules, recordExisting],
    });

    expect(seen).toEqual([[], ["inv-001.pdf"], ["inv-001.pdf", "inv-002.pdf"]]);
  });

  it("extracts up to 3 invoices at a time", async () => {
    const results: Record<string, ExtractionResult> = {};
    for (let n = 1; n <= 7; n++) {
      addPdf(`inv-00${n}.pdf`, String(n));
      results[String(n)] = success(`INV-${n}`);
    }
    const stub = stubExtractor(
      results,
      Object.fromEntries(Object.keys(results).map((k) => [k, 10])),
    );

    await runPipeline({
      store,
      extractor: stub.extractor,
      companyId: company.id,
      inboxDir,
      accounting,
    });

    expect(stub.maxInFlight()).toBe(3);
    expect(store.listInvoices(company.id)).toHaveLength(7);
  });

  it("refuses to run for a company that isn't in the store", async () => {
    const { extractor } = stubExtractor({});
    await expect(
      runPipeline({ store, extractor, companyId: "company-x", inboxDir, accounting }),
    ).rejects.toThrow(/company-x/);
  });
});

describe("formatSummary", () => {
  it("reports processed, skipped, posted, and flagged with codes", () => {
    const text = formatSummary({
      processed: [
        { fileName: "inv-001.pdf", invoiceId: "a", status: "posted", flags: [] },
        {
          fileName: "inv-002.pdf",
          invoiceId: "b",
          status: "flagged",
          flags: [
            { code: "missing_required_field", severity: "hard", reason: "Missing invoice number." },
          ],
        },
      ],
      skipped: [
        { fileName: "inv-003.pdf", reason: "already_processed" },
        { fileName: "inv-004.pdf", reason: "unreadable" },
      ],
    });

    expect(text).toBe(
      [
        "Processed: 2",
        "Skipped: 2",
        "  inv-004.pdf: unreadable",
        "Posted: 1",
        "  inv-001.pdf",
        "Flagged: 1",
        "  inv-002.pdf: missing_required_field (hard) Missing invoice number.",
      ].join("\n"),
    );
  });
});
