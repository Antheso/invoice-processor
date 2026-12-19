import type { Flag } from "@invoice-processor/core";
import type { Store } from "@invoice-processor/core/store";
import type { FastifyInstance } from "fastify";
import { beforeEach, describe, expect, it } from "vitest";
import {
  closedPortUrl,
  companyA,
  companyB,
  fieldsFor,
  injectFetch,
  seededStore,
  testApp,
} from "../test-helpers.ts";
import { createHttpReviewApi } from "./http-review-api.ts";
import { ReviewApiError } from "./review-api.ts";

const BASE_URL = "http://api.test";

const extraction = {
  rawOutput: "{}",
  metadata: { model: "stub", promptVersion: "test", timestamp: "2026-01-20T10:00:00.000Z" },
};
const wrongBuyer: Flag = { code: "wrong_buyer", severity: "hard", reason: "Wrong buyer." };
const unknownSupplier: Flag = {
  code: "unknown_supplier",
  severity: "soft",
  reason: "Unknown supplier.",
};

let store: Store;
let app: FastifyInstance;
let counter = 0;

function insert(companyId: string, status: "flagged" | "posted", flags: Flag[]): string {
  counter++;
  const company = companyId === companyA.id ? companyA : companyB;
  return store.insertInvoice(companyId, {
    fileName: `INV-${counter}.pdf`,
    sha256: String(counter).padStart(64, "0"),
    fields: fieldsFor(company, `INV-${counter}`),
    status,
    flags,
    extraction,
  }).id;
}

const apiFor = (companyId: string) =>
  createHttpReviewApi({ baseUrl: BASE_URL, companyId, fetchImpl: injectFetch(app) });

/** The error a call rejects with. */
async function refusal(call: Promise<unknown>): Promise<ReviewApiError> {
  const error = await call.then(
    () => null,
    (reason: unknown) => reason,
  );
  if (!(error instanceof ReviewApiError)) throw new Error(`Expected a ReviewApiError: ${error}`);
  return error;
}

beforeEach(() => {
  store = seededStore();
  app = testApp(store);
});

describe("the HTTP review API client", () => {
  it("lists only the flagged invoices of its own company", async () => {
    const flaggedA = insert(companyA.id, "flagged", [unknownSupplier]);
    insert(companyA.id, "posted", []);
    const flaggedB = insert(companyB.id, "flagged", [wrongBuyer]);

    const listA = await apiFor(companyA.id).listFlaggedInvoices();
    const listB = await apiFor(companyB.id).listFlaggedInvoices();

    expect(listA.map((invoice) => invoice.id)).toEqual([flaggedA]);
    expect(listB.map((invoice) => invoice.id)).toEqual([flaggedB]);
  });

  it("can't read or approve another company's invoice", async () => {
    const id = insert(companyA.id, "flagged", [unknownSupplier]);
    const apiB = apiFor(companyB.id);

    expect(await refusal(apiB.getInvoice(id))).toMatchObject({ status: 404 });
    expect(await refusal(apiB.approveInvoice(id, { overrideReason: "Looks fine." }))).toMatchObject(
      { status: 404 },
    );
    expect(store.getInvoice(companyA.id, id)?.status).toBe("flagged");
  });

  it("gets an invoice with its fields and flags", async () => {
    const id = insert(companyA.id, "flagged", [unknownSupplier]);

    const invoice = await apiFor(companyA.id).getInvoice(id);

    expect(invoice).toMatchObject({ id, status: "flagged", flags: [unknownSupplier] });
    expect(invoice.fields?.invoiceNumber).toBe(`INV-${counter}`);
  });

  it("approves with an override reason, and carries the API's refusals", async () => {
    const api = apiFor(companyA.id);
    const soft = insert(companyA.id, "flagged", [unknownSupplier]);
    const hard = insert(companyA.id, "flagged", [wrongBuyer]);

    expect(await refusal(api.approveInvoice(soft, {}))).toMatchObject({
      status: 422,
      message: "An override reason is required to approve with soft flags.",
    });
    expect(await refusal(api.approveInvoice(hard, {}))).toMatchObject({
      status: 409,
      message: "Hard flags block approval: wrong_buyer.",
    });
    const approved = await api.approveInvoice(soft, { overrideReason: "New supplier, checked." });
    expect(approved.status).toBe("posted");
  });

  it("rejects with a reason, and refuses a blank one", async () => {
    const api = apiFor(companyA.id);
    const id = insert(companyA.id, "flagged", [wrongBuyer]);

    expect(await refusal(api.rejectInvoice(id, { reason: " " }))).toMatchObject({ status: 400 });
    const rejected = await api.rejectInvoice(id, { reason: "Not ours." });
    expect(rejected.status).toBe("rejected");
  });

  it("reports an unreachable API with no status", async () => {
    const baseUrl = new URL(await closedPortUrl()).origin;
    const api = createHttpReviewApi({ baseUrl, companyId: companyA.id });

    const error = await refusal(api.listFlaggedInvoices());

    expect(error.status).toBeNull();
    expect(error.message).toContain(`${baseUrl}/api/invoices`);
  });
});
