import type { Flag, InvoiceDetail, InvoiceFields } from "@invoice-processor/core";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { json, mockFetch } from "../test/fetch-mock.ts";
import { renderApp } from "../test/render.tsx";

afterEach(() => vi.unstubAllGlobals());

const totalsMismatch: Flag = {
  code: "totals_mismatch",
  severity: "hard",
  reason: "Gross total 120.00 € ≠ sum of the lines 121.00 €.",
};

const fields: InvoiceFields = {
  supplierName: "UAB Šiaurės baldai",
  supplierVatNumber: "LT123456715",
  buyerName: "UAB A",
  buyerVatNumber: "LT100000000011",
  invoiceNumber: "SB-2026-001",
  issueDate: "2026-01-15",
  dueDate: null,
  currency: "EUR",
  lineItems: [
    {
      description: "Office chair",
      quantity: 2,
      unitPrice: 5000,
      net: 10000,
      vatRate: 21,
      vatAmount: 2100,
      vatAmountComputed: true,
    },
  ],
  netTotal: 10000,
  vatTotal: 2100,
  grossTotal: 12000,
};

function invoiceWith(overrides: Partial<InvoiceDetail> = {}): InvoiceDetail {
  return {
    id: "id-1",
    companyId: "company-a",
    fileName: "inv-001.pdf",
    sha256: "a".repeat(64),
    fields,
    status: "flagged",
    flags: [totalsMismatch],
    createdAt: "2026-01-20T10:00:00.000Z",
    extraction: {
      rawOutput: "{}",
      metadata: { model: "claude-test", promptVersion: "3", timestamp: "2026-01-20T10:00:00.000Z" },
    },
    history: [],
    ...overrides,
  };
}

const corrected = invoiceWith({
  fields: { ...fields, grossTotal: 12100 },
  flags: [],
  history: [
    {
      type: "corrected",
      changes: [{ field: "grossTotal", oldValue: 12000, newValue: 12100 }],
      at: "2026-01-21T09:00:00.000Z",
    },
  ],
});

describe("Editing fields on the invoice detail page", () => {
  it("saves a corrected total in cents, then shows the new flags and the correction", async () => {
    const requests = mockFetch(({ method }) =>
      method === "PATCH" ? json(corrected) : json(invoiceWith()),
    );
    renderApp("/invoices/id-1");

    expect(await screen.findByRole("button", { name: "Approve" })).toBeDisabled();
    await userEvent.click(screen.getByRole("button", { name: "Edit fields" }));
    expect(screen.getByRole("button", { name: "Reject" })).toBeDisabled();
    const total = screen.getByRole("textbox", { name: "Gross total (€)" });
    expect(total).toHaveValue("120.00");
    await userEvent.clear(total);
    await userEvent.type(total, "121,00");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));

    expect(await screen.findByText("121.00 €")).toBeInTheDocument();
    expect(screen.queryByRole("list", { name: "Flags" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Approve" })).toBeEnabled();
    const history = within(screen.getByRole("list", { name: "Review history" }));
    expect(history.getByText(/Gross total: 120\.00 € → 121\.00 €/)).toBeInTheDocument();

    const patch = requests.find((request) => request.method === "PATCH");
    expect(patch?.url.pathname).toBe("/api/invoices/id-1");
    const line = { ...fields.lineItems[0]! };
    delete line.vatAmountComputed;
    expect(patch?.body).toEqual({ ...fields, grossTotal: 12100, lineItems: [line] });
  });

  it("edits a line item, and blank optional fields are sent as missing", async () => {
    const requests = mockFetch(({ method }) =>
      method === "PATCH" ? json(corrected) : json(invoiceWith()),
    );
    renderApp("/invoices/id-1");

    await userEvent.click(await screen.findByRole("button", { name: "Edit fields" }));
    const vat = screen.getByRole("textbox", { name: "Line 1 VAT (€)" });
    await userEvent.clear(vat);
    await userEvent.type(vat, "21.01");
    await userEvent.clear(screen.getByRole("textbox", { name: "Buyer" }));
    await userEvent.click(screen.getByRole("button", { name: "Save" }));

    await screen.findByRole("button", { name: "Edit fields" });
    const patch = requests.find((request) => request.method === "PATCH");
    expect(patch?.body).toMatchObject({
      buyerName: null,
      lineItems: [{ vatAmount: 2101 }],
    });
  });

  it("won't save an amount that isn't euros and cents", async () => {
    const requests = mockFetch(() => json(invoiceWith()));
    renderApp("/invoices/id-1");

    await userEvent.click(await screen.findByRole("button", { name: "Edit fields" }));
    const total = screen.getByRole("textbox", { name: "Gross total (€)" });
    await userEvent.clear(total);
    await userEvent.type(total, "12.345");

    expect(total).toHaveAccessibleDescription(/euros/i);
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
    expect(requests.every((request) => request.method === "GET")).toBe(true);
  });

  it("shows the API's error and keeps the form open", async () => {
    mockFetch(({ method }) =>
      method === "PATCH"
        ? json({ error: "Only flagged invoices can be reviewed; this one is posted." }, 409)
        : json(invoiceWith()),
    );
    renderApp("/invoices/id-1");

    await userEvent.click(await screen.findByRole("button", { name: "Edit fields" }));
    await userEvent.click(screen.getByRole("button", { name: "Save" }));

    expect(await screen.findByText(/Only flagged invoices/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save" })).toBeInTheDocument();
  });

  it("offers no editing once the invoice is no longer flagged", async () => {
    mockFetch(() => json(invoiceWith({ status: "posted", flags: [] })));
    renderApp("/invoices/id-1");

    await screen.findByRole("heading", { name: "inv-001.pdf" });
    expect(screen.queryByRole("button", { name: "Edit fields" })).not.toBeInTheDocument();
  });
});
