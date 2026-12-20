import type { LedgerEntry } from "@invoice-processor/core";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { json, mockFetch } from "../test/fetch-mock.ts";
import { renderApp } from "../test/render.tsx";

afterEach(() => vi.unstubAllGlobals());

const entry: LedgerEntry = {
  id: "entry-1",
  companyId: "company-001",
  invoiceId: "id-1",
  supplierId: "supplier-001",
  supplierName: "UAB Šiaurės baldai",
  supplierVatNumber: "LT123456715",
  invoiceNumber: "SB-2026-001",
  netTotal: 102030,
  vatTotal: 21426,
  grossTotal: 123456,
  postedAt: "2026-01-20T10:00:00.000Z",
};

const rowOf = (text: string) => screen.getByText(text).closest('[role="row"]') as HTMLElement;

describe("Ledger page", () => {
  it("lists what the mock ERP received, with amounts in euros", async () => {
    const requests = mockFetch(() => json({ entries: [entry] }));

    renderApp("/ledger");

    expect(await screen.findByRole("heading", { name: "Ledger" })).toBeInTheDocument();
    expect(await screen.findByText("SB-2026-001")).toBeInTheDocument();
    const row = within(rowOf("SB-2026-001"));
    expect(row.getByText("UAB Šiaurės baldai")).toBeInTheDocument();
    expect(row.getByText("1020.30 €")).toBeInTheDocument();
    expect(row.getByText("214.26 €")).toBeInTheDocument();
    expect(row.getByText("1234.56 €")).toBeInTheDocument();
    expect(row.getByText(new Date(entry.postedAt).toLocaleString())).toBeInTheDocument();
    expect(requests.map((r) => r.url.pathname)).toEqual(["/mock-erp/entries"]);
  });

  it("is reachable from the navigation", async () => {
    mockFetch(({ url }) =>
      json(url.pathname === "/mock-erp/entries" ? { entries: [] } : { invoices: [] }),
    );
    renderApp("/invoices");

    await userEvent.click(screen.getByRole("link", { name: "Ledger" }));

    expect(await screen.findByRole("heading", { name: "Ledger" })).toBeInTheDocument();
    expect(await screen.findByText(/Nothing posted yet/)).toBeInTheDocument();
  });

  it("shows an error with a retry when the ledger can't be loaded", async () => {
    let fail = true;
    mockFetch(() =>
      fail ? json({ error: "Unknown company: x" }, 404) : json({ entries: [entry] }),
    );

    renderApp("/ledger");

    expect(await screen.findByText("Unknown company: x")).toBeInTheDocument();
    fail = false;
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("SB-2026-001")).toBeInTheDocument();
  });
});
