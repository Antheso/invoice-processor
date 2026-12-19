import { afterEach, describe, expect, it } from "vitest";
import { createHttpAccountingClient } from "../mock-erp/http-client.ts";
import {
  closedPortUrl,
  companyA,
  fieldsFor,
  makeInbox,
  seededStore,
  testApp,
} from "../test-helpers.ts";

describe("POST /api/pipeline/run", () => {
  let inbox: ReturnType<typeof makeInbox> | undefined;
  afterEach(() => inbox?.remove());

  it("processes the inbox, posts clean invoices to the mock ERP, and a second run skips the files", async () => {
    inbox = makeInbox(["INV-1", "INV-2"]);
    const app = testApp(seededStore(), { inboxDir: inbox.dir });

    const first = await app.inject({ method: "POST", url: "/api/pipeline/run" });

    expect(first.statusCode).toBe(200);
    expect(first.json()).toEqual({
      processed: [
        { fileName: "INV-1.pdf", invoiceId: expect.any(String), status: "posted", flags: [] },
        { fileName: "INV-2.pdf", invoiceId: expect.any(String), status: "posted", flags: [] },
      ],
      skipped: [],
    });
    const list = await app.inject({ method: "GET", url: "/api/invoices?status=posted" });
    expect(list.json().invoices).toHaveLength(2);
    const ledger = await app.inject({ method: "GET", url: "/mock-erp/entries" });
    const ids = first.json().processed.map((file: { invoiceId: string }) => file.invoiceId);
    expect(ledger.json().entries).toEqual([
      expect.objectContaining({ invoiceId: ids[0], invoiceNumber: "INV-1", grossTotal: 12100 }),
      expect.objectContaining({ invoiceId: ids[1], invoiceNumber: "INV-2", grossTotal: 12100 }),
    ]);

    const second = await app.inject({ method: "POST", url: "/api/pipeline/run" });
    expect(second.json()).toEqual({
      processed: [],
      skipped: [
        { fileName: "INV-1.pdf", reason: "already_processed" },
        { fileName: "INV-2.pdf", reason: "already_processed" },
      ],
    });
  });

  it("flags an invoice the mock ERP already has (409) with posting_failed", async () => {
    inbox = makeInbox(["INV-1"]);
    const app = testApp(seededStore(), { inboxDir: inbox.dir });
    const fields = fieldsFor(companyA, "INV-1");
    await app.inject({
      method: "POST",
      url: "/mock-erp/entries",
      payload: {
        invoiceId: "posted-elsewhere",
        supplierId: null,
        supplierName: fields.supplierName,
        supplierVatNumber: fields.supplierVatNumber,
        invoiceNumber: "INV-1",
        netTotal: 10000,
        vatTotal: 2100,
        grossTotal: 12100,
      },
    });

    const run = await app.inject({ method: "POST", url: "/api/pipeline/run" });

    expect(run.json().processed).toEqual([
      expect.objectContaining({
        status: "flagged",
        flags: [
          {
            code: "posting_failed",
            severity: "hard",
            reason:
              "The ERP refused the posting as a duplicate: it already has invoice INV-1 " +
              "from supplier LT123456715.",
          },
        ],
      }),
    ]);
    const ledger = await app.inject({ method: "GET", url: "/mock-erp/entries" });
    expect(ledger.json().entries).toHaveLength(1);
  });

  it("flags invoices with posting_failed when the mock ERP is unreachable", async () => {
    inbox = makeInbox(["INV-1"]);
    const url = await closedPortUrl();
    const app = testApp(seededStore(), {
      inboxDir: inbox.dir,
      createAccountingClient: () => createHttpAccountingClient(url),
    });

    const run = await app.inject({ method: "POST", url: "/api/pipeline/run" });

    expect(run.statusCode).toBe(200);
    const [file] = run.json().processed;
    expect(file.status).toBe("flagged");
    expect(file.flags).toEqual([
      {
        code: "posting_failed",
        severity: "hard",
        reason: expect.stringMatching(
          new RegExp(
            `^The ERP could not be reached \\(${url}/entries: .*ECONNREFUSED.*\\)\\. Is the server running\\?$`,
          ),
        ),
      },
    ]);
    const list = await app.inject({ method: "GET", url: "/api/invoices?status=flagged" });
    expect(list.json().invoices).toHaveLength(1);
  });

  it("returns a clear 503 when extraction isn't configured, and the server keeps serving", async () => {
    inbox = makeInbox(["INV-1"]);
    const app = testApp(seededStore(), {
      inboxDir: inbox.dir,
      createExtractor: () => {
        throw new Error("ANTHROPIC_API_KEY is not set.");
      },
    });

    const response = await app.inject({ method: "POST", url: "/api/pipeline/run" });

    expect(response.statusCode).toBe(503);
    expect(response.json()).toEqual({
      error: "Extraction is not configured: ANTHROPIC_API_KEY is not set.",
    });
    const health = await app.inject({ method: "GET", url: "/api/health" });
    expect(health.statusCode).toBe(200);
  });

  it("returns 503 when the inbox folder is missing", async () => {
    const app = testApp(seededStore(), { inboxDir: "/nonexistent-inbox" });

    const response = await app.inject({ method: "POST", url: "/api/pipeline/run" });

    expect(response.statusCode).toBe(503);
    expect(response.json().error).toMatch(/pnpm run reset/);
  });

  it("refuses a second run for the company while one is in progress", async () => {
    inbox = makeInbox(["INV-1"]);
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    const app = testApp(seededStore(), {
      inboxDir: inbox.dir,
      createExtractor: () => ({
        async extract() {
          await gate;
          return {
            ok: false,
            flag: { code: "extraction_failed", severity: "hard", reason: "stub" },
            rawOutput: null,
            metadata: {
              model: "stub",
              promptVersion: "test",
              timestamp: "2026-01-20T10:00:00.000Z",
            },
          };
        },
      }),
    });

    const first = app.inject({ method: "POST", url: "/api/pipeline/run" });
    await new Promise((resolve) => setTimeout(resolve, 10));
    const second = await app.inject({ method: "POST", url: "/api/pipeline/run" });
    release();

    expect(second.statusCode).toBe(409);
    expect((await first).statusCode).toBe(200);
  });
});
