import type { InvoiceListItem, PipelineSummary } from "@invoice-processor/core";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { json, mockFetch } from "../test/fetch-mock.ts";
import { renderApp } from "../test/render.tsx";

afterEach(() => vi.unstubAllGlobals());

const posted: InvoiceListItem = {
  id: "id-1",
  fileName: "inv-001.pdf",
  supplierName: "UAB Šiaurės baldai",
  invoiceNumber: "SB-2026-001",
  grossTotal: 123456,
  status: "posted",
  flagCount: 0,
  flagCodes: [],
  createdAt: "2026-01-20T10:00:00.000Z",
};
const flagged: InvoiceListItem = {
  id: "id-2",
  fileName: "inv-002.pdf",
  supplierName: null,
  invoiceNumber: null,
  grossTotal: null,
  status: "flagged",
  flagCount: 2,
  flagCodes: ["totals_mismatch", "unknown_supplier"],
  createdAt: "2026-01-20T10:00:01.000Z",
};

const rowOf = (text: string) => screen.getByText(text).closest('[role="row"]') as HTMLElement;

describe("Invoices page", () => {
  it("lists invoices with supplier, number, gross total in euros, status and flag count", async () => {
    mockFetch(() => json({ invoices: [posted, flagged] }));

    renderApp("/invoices");

    expect(await screen.findByText("inv-001.pdf")).toBeInTheDocument();
    const first = within(rowOf("inv-001.pdf"));
    expect(first.getByText("UAB Šiaurės baldai")).toBeInTheDocument();
    expect(first.getByText("SB-2026-001")).toBeInTheDocument();
    expect(first.getByText("1234.56 €")).toBeInTheDocument();
    expect(first.getByText("Posted")).toBeInTheDocument();
    expect(first.getByText("0")).toBeInTheDocument();

    const second = within(rowOf("inv-002.pdf"));
    expect(second.getByText("Flagged")).toBeInTheDocument();
    expect(second.getByText("2")).toBeInTheDocument();
  });

  it("shows an empty state when there are no invoices", async () => {
    mockFetch(() => json({ invoices: [] }));

    renderApp("/invoices");

    expect(await screen.findByText(/No invoices yet/)).toBeInTheDocument();
  });

  it("shows an error with a retry when the list can't be loaded", async () => {
    let fail = true;
    mockFetch(() =>
      fail ? json({ error: "Unknown company: x" }, 404) : json({ invoices: [posted] }),
    );

    renderApp("/invoices");

    expect(await screen.findByText("Unknown company: x")).toBeInTheDocument();
    fail = false;
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("inv-001.pdf")).toBeInTheDocument();
    expect(screen.queryByText("Unknown company: x")).not.toBeInTheDocument();
  });

  it("filters by status through the API", async () => {
    const requests = mockFetch(({ url }) =>
      json({
        invoices: url.searchParams.get("status") === "flagged" ? [flagged] : [posted, flagged],
      }),
    );
    renderApp("/invoices");
    expect(await screen.findByText("inv-001.pdf")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Flagged" }));

    await waitFor(() => expect(screen.queryByText("inv-001.pdf")).not.toBeInTheDocument());
    expect(screen.getByText("inv-002.pdf")).toBeInTheDocument();
    expect(requests.at(-1)?.url.search).toBe("?status=flagged");
    expect(screen.getByRole("button", { name: "Flagged" })).toHaveAttribute("aria-pressed", "true");

    await userEvent.click(screen.getByRole("button", { name: "All" }));
    expect(await screen.findByText("inv-001.pdf")).toBeInTheDocument();
    expect(requests.at(-1)?.url.search).toBe("");
  });

  it("runs the pipeline, shows the summary and refreshes the list", async () => {
    let processed = false;
    let finishRun: () => void = () => {};
    const summary: PipelineSummary = {
      processed: [
        { fileName: "inv-001.pdf", invoiceId: "id-1", status: "posted", flags: [] },
        {
          fileName: "inv-002.pdf",
          invoiceId: "id-2",
          status: "flagged",
          flags: [{ code: "totals_mismatch", severity: "hard", reason: "Totals differ" }],
        },
      ],
      skipped: [{ fileName: "inv-000.pdf", reason: "already_processed" }],
    };
    const requests = mockFetch(({ method }) => {
      if (method === "POST") {
        return new Promise((resolve) => {
          finishRun = () => {
            processed = true;
            resolve(json(summary));
          };
        });
      }
      return json({ invoices: processed ? [posted, flagged] : [] });
    });
    renderApp("/invoices");
    expect(await screen.findByText(/No invoices yet/)).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Run pipeline" }));

    const button = screen.getByRole("button", { name: /Run pipeline/ });
    expect(button).toBeDisabled();
    expect(requests.at(-1)).toMatchObject({ method: "POST" });
    expect(requests.at(-1)?.url.pathname).toBe("/api/pipeline/run");

    finishRun();

    expect(
      await screen.findByText("Processed 2: 1 posted, 1 flagged. Skipped 1."),
    ).toBeInTheDocument();
    expect(await screen.findByText("inv-001.pdf")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Run pipeline" })).toBeEnabled();
  });

  it("shows the error when the pipeline run fails", async () => {
    mockFetch(({ method }) =>
      method === "POST"
        ? json({ error: "Extraction is not configured: ANTHROPIC_API_KEY is not set." }, 503)
        : json({ invoices: [] }),
    );
    renderApp("/invoices");
    await screen.findByText(/No invoices yet/);

    await userEvent.click(screen.getByRole("button", { name: "Run pipeline" }));

    expect(
      await screen.findByText("Extraction is not configured: ANTHROPIC_API_KEY is not set."),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Run pipeline" })).toBeEnabled();
  });

  it("opens an invoice's detail page from the list", async () => {
    mockFetch(({ url }) =>
      url.pathname === "/api/invoices"
        ? json({ invoices: [posted, flagged] })
        : json({ error: "Invoice not found: id-2" }, 404),
    );
    renderApp("/invoices");

    await userEvent.click(await screen.findByRole("link", { name: "inv-002.pdf" }));

    expect(await screen.findByText("Invoice not found: id-2")).toBeInTheDocument();
  });
});
