import type { Flag, InvoiceDetail } from "@invoice-processor/core";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { json, mockFetch } from "../test/fetch-mock.ts";
import { renderApp } from "../test/render.tsx";

afterEach(() => vi.unstubAllGlobals());

const totalsMismatch: Flag = {
  code: "totals_mismatch",
  severity: "hard",
  reason: "Net total + VAT total differs from the gross total.",
};
const unknownSupplier: Flag = {
  code: "unknown_supplier",
  severity: "soft",
  reason: "No supplier with VAT number LT999999999.",
};

function invoiceWith(flags: Flag[], overrides: Partial<InvoiceDetail> = {}): InvoiceDetail {
  return {
    id: "id-1",
    companyId: "company-a",
    fileName: "inv-001.pdf",
    sha256: "a".repeat(64),
    fields: {
      supplierName: "UAB Šiaurės baldai",
      supplierVatNumber: "LT999999999",
      buyerName: "UAB A",
      buyerVatNumber: "LT100000000011",
      invoiceNumber: "SB-2026-001",
      issueDate: "2026-01-15",
      dueDate: "2026-02-15",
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
      grossTotal: 12100,
    },
    status: "flagged",
    flags,
    createdAt: "2026-01-20T10:00:00.000Z",
    extraction: {
      rawOutput: "{}",
      metadata: { model: "claude-test", promptVersion: "3", timestamp: "2026-01-20T10:00:00.000Z" },
    },
    history: [],
    ...overrides,
  };
}

describe("Invoice detail page", () => {
  it("shows the flags, extracted fields with line items, and the PDF side by side", async () => {
    mockFetch(() => json(invoiceWith([totalsMismatch, unknownSupplier])));

    renderApp("/invoices/id-1");

    expect(await screen.findByRole("heading", { name: "inv-001.pdf" })).toBeInTheDocument();
    const flags = within(screen.getByRole("list", { name: "Flags" }));
    expect(flags.getByText(totalsMismatch.reason)).toBeInTheDocument();
    expect(flags.getByText(unknownSupplier.reason)).toBeInTheDocument();
    expect(flags.getByText(/hard/i, { selector: ".MuiChip-label" })).toBeInTheDocument();
    expect(flags.getByText(/soft/i, { selector: ".MuiChip-label" })).toBeInTheDocument();

    expect(screen.getByText("SB-2026-001")).toBeInTheDocument();
    expect(screen.getByText("UAB Šiaurės baldai")).toBeInTheDocument();
    expect(screen.getByText("121.00 €")).toBeInTheDocument();
    const lines = within(screen.getByRole("table", { name: "Line items" }));
    expect(lines.getByText("Office chair")).toBeInTheDocument();
    expect(lines.getByText("21.00 €")).toBeInTheDocument();
    expect(lines.getByText(/computed/i)).toBeInTheDocument();

    expect(screen.getByTitle("Original PDF")).toHaveAttribute("src", "/api/invoices/id-1/pdf");
  });

  it("disables approve with an explanation while hard flags remain", async () => {
    const requests = mockFetch(() => json(invoiceWith([totalsMismatch, unknownSupplier])));

    renderApp("/invoices/id-1");

    const approve = await screen.findByRole("button", { name: "Approve" });
    expect(approve).toBeDisabled();
    expect(approve).toHaveAccessibleDescription(/hard flags.*totals_mismatch/i);
    expect(requests.every((request) => request.method === "GET")).toBe(true);
  });

  it("asks for an override reason when soft flags remain, then shows the posted status", async () => {
    const requests = mockFetch(({ method }) =>
      method === "POST"
        ? json(
            invoiceWith([unknownSupplier], {
              status: "posted",
              history: [
                {
                  type: "approved",
                  overrideReason: "New supplier, checked",
                  outcome: "posted",
                  at: "2026-01-21T09:00:00.000Z",
                },
              ],
            }),
          )
        : json(invoiceWith([unknownSupplier])),
    );
    renderApp("/invoices/id-1");

    await userEvent.click(await screen.findByRole("button", { name: "Approve" }));

    const dialog = within(await screen.findByRole("dialog"));
    const confirm = dialog.getByRole("button", { name: "Approve and post" });
    expect(confirm).toBeDisabled();
    await userEvent.type(dialog.getByLabelText(/Override reason/), "New supplier, checked");
    await userEvent.click(confirm);

    expect(await screen.findByText("Posted", { selector: ".MuiChip-label" })).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByText(/New supplier, checked/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Approve" })).not.toBeInTheDocument();
    const post = requests.find((request) => request.method === "POST");
    expect(post?.url.pathname).toBe("/api/invoices/id-1/approve");
    expect(post?.body).toEqual({ overrideReason: "New supplier, checked" });
  });

  it("shows why posting failed after an approve", async () => {
    const failed: Flag = {
      code: "posting_failed",
      severity: "hard",
      reason: "The ERP could not be reached (fetch failed). Is the server running?",
    };
    mockFetch(({ method }) =>
      json(invoiceWith(method === "POST" ? [failed] : [{ ...failed, reason: "Earlier failure" }])),
    );
    renderApp("/invoices/id-1");

    await userEvent.click(await screen.findByRole("button", { name: "Approve" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(failed.reason);
    expect(screen.getByRole("button", { name: "Approve" })).toBeEnabled();
  });

  it("asks for a reason to reject, then shows the rejected status", async () => {
    const requests = mockFetch(({ method }) =>
      json(invoiceWith([totalsMismatch], method === "POST" ? { status: "rejected" } : {})),
    );
    renderApp("/invoices/id-1");

    await userEvent.click(await screen.findByRole("button", { name: "Reject" }));

    const dialog = within(await screen.findByRole("dialog"));
    const confirm = dialog.getByRole("button", { name: "Reject invoice" });
    expect(confirm).toBeDisabled();
    await userEvent.type(dialog.getByLabelText(/Reason/), "Wrong totals, asked for a new one");
    await userEvent.click(confirm);

    expect(await screen.findByText("Rejected", { selector: ".MuiChip-label" })).toBeInTheDocument();
    const post = requests.find((request) => request.method === "POST");
    expect(post?.url.pathname).toBe("/api/invoices/id-1/reject");
    expect(post?.body).toEqual({ reason: "Wrong totals, asked for a new one" });
    expect(screen.queryByRole("button", { name: "Reject" })).not.toBeInTheDocument();
  });

  it("shows the API's error when an action is refused", async () => {
    mockFetch(({ method }) =>
      method === "POST"
        ? json({ error: "Only flagged invoices can be reviewed; this one is posted." }, 409)
        : json(invoiceWith([totalsMismatch])),
    );
    renderApp("/invoices/id-1");

    await userEvent.click(await screen.findByRole("button", { name: "Reject" }));
    await userEvent.type(within(screen.getByRole("dialog")).getByLabelText(/Reason/), "x");
    await userEvent.click(screen.getByRole("button", { name: "Reject invoice" }));

    expect(await screen.findByText(/Only flagged invoices/)).toBeInTheDocument();
  });

  it("shows an error for an unknown invoice", async () => {
    mockFetch(() => json({ error: "Invoice not found: nope" }, 404));

    renderApp("/invoices/nope");

    expect(await screen.findByText("Invoice not found: nope")).toBeInTheDocument();
  });
});
