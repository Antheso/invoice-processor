import type { ExpectedInvoice, InvoiceFields } from "@invoice-processor/core";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { loadExpected } from "./expected.ts";

const FIELDS: InvoiceFields = {
  supplierName: "UAB Testo tiekėjas",
  supplierVatNumber: null,
  buyerName: null,
  buyerVatNumber: null,
  invoiceNumber: "TT-1",
  issueDate: "2026-10-01",
  dueDate: null,
  currency: "EUR",
  lineItems: [],
  netTotal: 100,
  vatTotal: 21,
  grossTotal: 121,
};

function invoice(file: string, set: "dev" | "holdout"): ExpectedInvoice {
  return { file, set, fields: FIELDS, expectedFlags: [] };
}

function expectedDir(dev: ExpectedInvoice[], holdout: ExpectedInvoice[]): string {
  const dir = mkdtempSync(path.join(tmpdir(), "expected-"));
  writeFileSync(path.join(dir, "dev.json"), JSON.stringify(dev));
  writeFileSync(path.join(dir, "holdout.json"), JSON.stringify(holdout));
  return dir;
}

describe("loadExpected", () => {
  it("reads the dev and holdout expected values", () => {
    const dir = expectedDir([invoice("inv-001.pdf", "dev")], [invoice("inv-002.pdf", "holdout")]);

    expect(loadExpected(dir).map(({ file, set }) => [file, set])).toEqual([
      ["inv-001.pdf", "dev"],
      ["inv-002.pdf", "holdout"],
    ]);
  });

  it("refuses an invoice filed under the wrong set", () => {
    const dir = expectedDir([invoice("inv-001.pdf", "holdout")], []);

    expect(() => loadExpected(dir)).toThrow("dev.json lists inv-001.pdf as holdout");
  });
});
