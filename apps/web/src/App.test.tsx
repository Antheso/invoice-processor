import { screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { json, mockFetch } from "./test/fetch-mock.ts";
import { renderApp } from "./test/render.tsx";

afterEach(() => vi.unstubAllGlobals());

describe("App", () => {
  it("shows the app shell with navigation and opens the invoice list by default", async () => {
    mockFetch(() => json({ invoices: [] }));

    renderApp("/");

    expect(screen.getByText("Invoice Processor")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Invoices" })).toHaveAttribute("href", "/invoices");
    expect(await screen.findByRole("heading", { name: "Invoices" })).toBeInTheDocument();
  });
});
