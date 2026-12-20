import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import type { Flag } from "@invoice-processor/core";
import type { NewInvoice, Store } from "@invoice-processor/core/store";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  closedPortUrl,
  companyA,
  companyB,
  fieldsFor,
  makeInbox,
  seededStore,
  testApp,
} from "../test-helpers.ts";
import { createHttpAccountingClient } from "../mock-erp/http-client.ts";

const asCompany = (id: string) => ({ "x-company-id": id });

const extraction = {
  rawOutput: '{"invoiceNumber":"INV-1"}',
  metadata: { model: "stub", promptVersion: "test", timestamp: "2026-01-20T10:00:00.000Z" },
};

const unknownSupplier: Flag = {
  code: "unknown_supplier",
  severity: "soft",
  reason: "No supplier with VAT number LT999999999.",
};
const totalsMismatch: Flag = {
  code: "totals_mismatch",
  severity: "hard",
  reason: "Net total + VAT total differs from the gross total.",
};
const postingFailed: Flag = {
  code: "posting_failed",
  severity: "hard",
  reason: "The ERP could not be reached.",
};

let store: Store;
let counter = 0;

/** Stores a flagged invoice of company A with these flags; returns its id. */
function flaggedInvoice(flags: Flag[], overrides: Partial<NewInvoice> = {}): string {
  counter++;
  return store.insertInvoice(companyA.id, {
    fileName: `INV-${counter}.pdf`,
    sha256: String(counter).padStart(64, "0"),
    fields: fieldsFor(companyA, `INV-${counter}`),
    status: "flagged",
    flags,
    extraction,
    ...overrides,
  }).id;
}

beforeEach(() => {
  store = seededStore();
});

describe("GET /api/invoices/:id", () => {
  it("returns the fields, flags, original extraction, status and review history", async () => {
    const id = flaggedInvoice([unknownSupplier]);
    const app = testApp(store);

    const response = await app.inject({ method: "GET", url: `/api/invoices/${id}` });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      id,
      companyId: companyA.id,
      fileName: `INV-${counter}.pdf`,
      sha256: expect.any(String),
      fields: fieldsFor(companyA, `INV-${counter}`),
      status: "flagged",
      flags: [unknownSupplier],
      createdAt: expect.any(String),
      extraction,
      history: [],
    });
  });

  it("returns 404 for an unknown id and for another company's invoice", async () => {
    const id = flaggedInvoice([unknownSupplier]);
    const app = testApp(store);

    for (const [url, headers] of [
      ["/api/invoices/nope", {}],
      [`/api/invoices/${id}`, asCompany(companyB.id)],
    ] as const) {
      const response = await app.inject({ method: "GET", url, headers });
      expect(response.statusCode, url).toBe(404);
      expect(response.json()).toEqual({ error: expect.stringMatching(/not found/i) });
    }
  });
});

describe("GET /api/invoices/:id/pdf", () => {
  let inbox: ReturnType<typeof makeInbox>;
  beforeEach(() => {
    inbox = makeInbox(["INV-1"]);
  });
  afterEach(() => inbox.remove());

  const storeInboxInvoice = () => {
    const bytes = readFileSync(path.join(inbox.dir, "INV-1.pdf"));
    return flaggedInvoice([unknownSupplier], {
      fileName: "INV-1.pdf",
      sha256: createHash("sha256").update(bytes).digest("hex"),
    });
  };

  it("serves the original PDF inline, by invoice id", async () => {
    const id = storeInboxInvoice();
    const app = testApp(store, { inboxDir: inbox.dir });

    const response = await app.inject({ method: "GET", url: `/api/invoices/${id}/pdf` });

    expect(response.statusCode).toBe(200);
    expect(response.headers["content-type"]).toBe("application/pdf");
    expect(response.headers["content-disposition"]).toMatch(/^inline/);
    expect(response.headers["x-frame-options"]).toBeUndefined();
    expect(response.body).toBe("%PDF-INV-1");
  });

  it("returns 404 for another company's invoice", async () => {
    const id = storeInboxInvoice();
    const app = testApp(store, { inboxDir: inbox.dir });

    const response = await app.inject({
      method: "GET",
      url: `/api/invoices/${id}/pdf`,
      headers: asCompany(companyB.id),
    });

    expect(response.statusCode).toBe(404);
  });

  it("returns 404 when the file is gone or is no longer the same file", async () => {
    const missing = flaggedInvoice([unknownSupplier], { fileName: "INV-404.pdf" });
    const changed = flaggedInvoice([unknownSupplier], { fileName: "INV-1.pdf" });
    const app = testApp(store, { inboxDir: inbox.dir });

    for (const id of [missing, changed]) {
      const response = await app.inject({ method: "GET", url: `/api/invoices/${id}/pdf` });
      expect(response.statusCode).toBe(404);
      expect(response.json().error).toMatch(/inbox/);
    }
  });

  it("never reads a file outside the inbox, whatever the stored file name", async () => {
    const id = flaggedInvoice([unknownSupplier], { fileName: "../secret.pdf" });
    const app = testApp(store, { inboxDir: inbox.dir });

    const response = await app.inject({ method: "GET", url: `/api/invoices/${id}/pdf` });

    expect(response.statusCode).toBe(404);
  });
});

describe("POST /api/invoices/:id/approve", () => {
  const approve = (app: ReturnType<typeof testApp>, id: string, body: object = {}, headers = {}) =>
    app.inject({ method: "POST", url: `/api/invoices/${id}/approve`, payload: body, headers });

  const ledgerOf = async (app: ReturnType<typeof testApp>) =>
    (await app.inject({ method: "GET", url: "/mock-erp/entries" })).json().entries;

  it("is refused while a hard flag remains", async () => {
    const id = flaggedInvoice([totalsMismatch, unknownSupplier]);
    const app = testApp(store);

    const response = await approve(app, id, { overrideReason: "Looks fine" });

    expect(response.statusCode).toBe(409);
    expect(response.json().error).toMatch(/totals_mismatch/);
    expect(store.getInvoice(companyA.id, id)?.status).toBe("flagged");
    expect(await ledgerOf(app)).toEqual([]);
  });

  it("requires an override reason when soft flags remain", async () => {
    const id = flaggedInvoice([unknownSupplier]);
    const app = testApp(store);

    for (const body of [{}, { overrideReason: "   " }]) {
      const response = await approve(app, id, body);
      expect(response.statusCode).toBe(422);
      expect(response.json().error).toMatch(/override reason/i);
    }
    expect(store.getInvoice(companyA.id, id)?.status).toBe("flagged");
    expect(await ledgerOf(app)).toEqual([]);
  });

  it("posts the invoice and records the override reason with a timestamp", async () => {
    const id = flaggedInvoice([unknownSupplier]);
    const app = testApp(store);

    const response = await approve(app, id, { overrideReason: "  New supplier, checked  " });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      id,
      status: "posted",
      flags: [unknownSupplier],
      history: [
        {
          type: "approved",
          overrideReason: "New supplier, checked",
          outcome: "posted",
          at: expect.stringMatching(/^\d{4}-\d\d-\d\dT/),
        },
      ],
    });
    expect(await ledgerOf(app)).toEqual([
      expect.objectContaining({ invoiceId: id, grossTotal: 12100 }),
    ]);
    const detail = await app.inject({ method: "GET", url: `/api/invoices/${id}` });
    expect(detail.json()).toEqual(response.json());
  });

  it("re-posts an invoice whose only hard flag is posting_failed", async () => {
    const id = flaggedInvoice([postingFailed]);
    const app = testApp(store);

    const response = await approve(app, id);

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      status: "posted",
      flags: [],
      history: [expect.objectContaining({ overrideReason: null, outcome: "posted" })],
    });
    expect(await ledgerOf(app)).toHaveLength(1);
  });

  it("keeps the invoice flagged with a fresh posting_failed when posting fails", async () => {
    const id = flaggedInvoice([postingFailed, unknownSupplier]);
    const unreachable = await closedPortUrl();
    const app = testApp(store, {
      createAccountingClient: () => createHttpAccountingClient(unreachable),
    });

    const response = await approve(app, id, { overrideReason: "Checked" });

    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.status).toBe("flagged");
    expect(body.flags).toEqual([
      unknownSupplier,
      expect.objectContaining({ code: "posting_failed", severity: "hard" }),
    ]);
    expect(body.flags[1].reason).not.toBe(postingFailed.reason);
    expect(body.history).toEqual([
      expect.objectContaining({ type: "approved", outcome: "posting_failed" }),
    ]);
  });

  it("only approves flagged invoices", async () => {
    const posted = flaggedInvoice([], { status: "posted" });
    const rejected = flaggedInvoice([unknownSupplier], { status: "rejected" });
    const app = testApp(store);

    for (const id of [posted, rejected]) {
      const response = await approve(app, id, { overrideReason: "x" });
      expect(response.statusCode).toBe(409);
      expect(response.json().error).toMatch(/only flagged/i);
    }
    expect(await ledgerOf(app)).toEqual([]);
  });

  it("returns 404 for another company's invoice and changes nothing", async () => {
    const id = flaggedInvoice([unknownSupplier]);
    const app = testApp(store);

    const response = await approve(app, id, { overrideReason: "x" }, asCompany(companyB.id));

    expect(response.statusCode).toBe(404);
    expect(store.getInvoice(companyA.id, id)?.status).toBe("flagged");
  });

  it("rejects a malformed body with 400", async () => {
    const id = flaggedInvoice([unknownSupplier]);
    const app = testApp(store);

    const response = await approve(app, id, { overrideReason: 42 });

    expect(response.statusCode).toBe(400);
  });
});

describe("POST /api/invoices/:id/reject", () => {
  const reject = (app: ReturnType<typeof testApp>, id: string, body: object, headers = {}) =>
    app.inject({ method: "POST", url: `/api/invoices/${id}/reject`, payload: body, headers });

  it("requires a reason", async () => {
    const id = flaggedInvoice([totalsMismatch]);
    const app = testApp(store);

    for (const body of [{}, { reason: "  " }]) {
      const response = await reject(app, id, body);
      expect(response.statusCode).toBe(400);
      expect(response.json().error).toMatch(/reason/i);
    }
    expect(store.getInvoice(companyA.id, id)?.status).toBe("flagged");
  });

  it("rejects a flagged invoice and records the reason with a timestamp", async () => {
    const id = flaggedInvoice([totalsMismatch]);
    const app = testApp(store);

    const response = await reject(app, id, { reason: " Duplicate of a paper invoice " });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      status: "rejected",
      flags: [totalsMismatch],
      history: [
        { type: "rejected", reason: "Duplicate of a paper invoice", at: expect.any(String) },
      ],
    });
    expect(store.getInvoice(companyA.id, id)?.status).toBe("rejected");
  });

  it("only rejects flagged invoices", async () => {
    const posted = flaggedInvoice([], { status: "posted" });
    const rejected = flaggedInvoice([totalsMismatch], { status: "rejected" });
    const app = testApp(store);

    for (const id of [posted, rejected]) {
      const response = await reject(app, id, { reason: "x" });
      expect(response.statusCode).toBe(409);
    }
    expect(store.getInvoice(companyA.id, posted)?.status).toBe("posted");
  });

  it("returns 404 for another company's invoice and changes nothing", async () => {
    const id = flaggedInvoice([totalsMismatch]);
    const app = testApp(store);

    const response = await reject(app, id, { reason: "x" }, asCompany(companyB.id));

    expect(response.statusCode).toBe(404);
    expect(store.getInvoice(companyA.id, id)?.status).toBe("flagged");
  });
});
