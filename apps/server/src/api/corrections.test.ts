import type { EditFieldsBody, Flag, InvoiceFields } from "@invoice-processor/core";
import type { NewInvoice, Store } from "@invoice-processor/core/store";
import { beforeEach, describe, expect, it } from "vitest";
import { companyA, companyB, fieldsFor, seededStore, testApp } from "../test-helpers.ts";

const extraction = {
  rawOutput: '{"grossTotal":120.00}',
  metadata: { model: "stub", promptVersion: "test", timestamp: "2026-01-20T10:00:00.000Z" },
};

const totalsMismatch: Flag = {
  code: "totals_mismatch",
  severity: "hard",
  reason: "Gross total 120.00 € ≠ sum of the lines 121.00 €.",
};

let store: Store;
let counter = 0;

/** Stores an invoice of company A (flagged by default); returns its id. */
function storeInvoice(overrides: Partial<NewInvoice> = {}): string {
  counter++;
  return store.insertInvoice(companyA.id, {
    fileName: `INV-${counter}.pdf`,
    sha256: String(counter).padStart(64, "0"),
    fields: fieldsFor(companyA, `INV-${counter}`),
    status: "flagged",
    flags: [],
    extraction,
    ...overrides,
  }).id;
}

/** An invoice whose gross total was misread as 120.00 € instead of 121.00 €. */
function misreadInvoice(): { id: string; fields: InvoiceFields } {
  const fields = { ...fieldsFor(companyA, `INV-${counter + 1}`), grossTotal: 12000 };
  return { id: storeInvoice({ fields, flags: [totalsMismatch] }), fields };
}

const patch = (id: string, body: unknown, headers: Record<string, string> = {}) =>
  testApp(store).inject({
    method: "PATCH",
    url: `/api/invoices/${id}`,
    payload: body as object,
    headers,
  });

beforeEach(() => {
  store = seededStore();
});

describe("PATCH /api/invoices/:id", () => {
  it("clears totals_mismatch once the total is fixed, and records the correction", async () => {
    const { id, fields } = misreadInvoice();

    const response = await patch(id, { ...fields, grossTotal: 12100 } satisfies EditFieldsBody);

    expect(response.statusCode).toBe(200);
    const detail = response.json();
    expect(detail.fields.grossTotal).toBe(12100);
    expect(detail.flags).toEqual([]);
    expect(detail.status).toBe("flagged");
    expect(detail.history).toEqual([
      {
        type: "corrected",
        changes: [{ field: "grossTotal", oldValue: 12000, newValue: 12100 }],
        at: expect.any(String),
      },
    ]);
    // Stored, and approvable now.
    expect(store.getInvoice(companyA.id, id)?.flags).toEqual([]);
    const approve = await testApp(store).inject({
      method: "POST",
      url: `/api/invoices/${id}/approve`,
      payload: {},
    });
    expect(approve.json().status).toBe("posted");
  });

  it("leaves the original extraction unchanged", async () => {
    const { id, fields } = misreadInvoice();

    const response = await patch(id, { ...fields, grossTotal: 12100 });

    expect(response.json().extraction).toEqual(extraction);
    expect(store.getExtraction(companyA.id, id)).toEqual(extraction);
  });

  it("adds duplicate when the edit makes it match an earlier invoice", async () => {
    storeInvoice({ status: "posted", fields: fieldsFor(companyA, "SB-1") });
    const { id, fields } = misreadInvoice();

    const response = await patch(id, { ...fields, grossTotal: 12100, invoiceNumber: "SB-1" });

    expect(response.statusCode).toBe(200);
    expect(response.json().flags.map((flag: Flag) => flag.code)).toEqual(["duplicate"]);
  });

  it("only edits flagged invoices", async () => {
    const id = storeInvoice({ status: "posted" });

    const response = await patch(id, fieldsFor(companyA, "INV-X"));

    expect(response.statusCode).toBe(409);
    expect(store.getInvoice(companyA.id, id)?.fields?.invoiceNumber).not.toBe("INV-X");
  });

  it("returns 404 for another company's invoice and changes nothing", async () => {
    const { id, fields } = misreadInvoice();

    const response = await patch(
      id,
      { ...fields, grossTotal: 12100 },
      { "x-company-id": companyB.id },
    );

    expect(response.statusCode).toBe(404);
    expect(store.getInvoice(companyA.id, id)?.fields?.grossTotal).toBe(12000);
    expect(store.listReviewEvents(companyA.id, id)).toEqual([]);
  });

  it("rejects a malformed body with 400: decimals for cents, a bad date, missing fields", async () => {
    const { id, fields } = misreadInvoice();

    for (const body of [
      { ...fields, grossTotal: 121.0 + 0.5 },
      { ...fields, issueDate: "15.01.2026" },
      { grossTotal: 12100 },
    ]) {
      const response = await patch(id, body);
      expect(response.statusCode, JSON.stringify(body)).toBe(400);
      expect(response.json()).toEqual({ error: expect.any(String) });
    }
    expect(store.getInvoice(companyA.id, id)?.fields).toEqual(fields);
  });

  it("clears extraction flags once the required fields are there", async () => {
    const id = storeInvoice({
      fields: null,
      flags: [{ code: "extraction_failed", severity: "hard", reason: "API error" }],
    });

    const response = await patch(id, fieldsFor(companyA, "INV-NEW"));

    expect(response.json().flags).toEqual([]);
    expect(response.json().history[0].changes).toContainEqual({
      field: "invoiceNumber",
      oldValue: null,
      newValue: "INV-NEW",
    });
  });
});
