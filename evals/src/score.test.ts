import type { ExpectedInvoice, ExtractionResult, InvoiceFields } from "@invoice-processor/core";
import { describe, expect, it } from "vitest";
import type { SampleResult } from "./samples.ts";
import { scoreSet } from "./score.ts";

const FIELDS: InvoiceFields = {
  supplierName: "UAB Testo tiekėjas",
  supplierVatNumber: "LT123456789",
  buyerName: "UAB Pirkėjas",
  buyerVatNumber: "LT987654321",
  invoiceNumber: "TT-2026/001",
  issueDate: "2026-10-01",
  dueDate: "2026-10-31",
  currency: "EUR",
  lineItems: [
    { description: "Kėdė", quantity: 2, unitPrice: 5000, net: 10000, vatRate: 21, vatAmount: 2100 },
    {
      description: "Stalas",
      quantity: 1,
      unitPrice: 20000,
      net: 20000,
      vatRate: 21,
      vatAmount: 4200,
    },
  ],
  netTotal: 30000,
  vatTotal: 6300,
  grossTotal: 36300,
};

function expected(file: string, fields: InvoiceFields = FIELDS): ExpectedInvoice {
  return { file, set: "dev", fields, expectedFlags: [] };
}

const metadata = { model: "test-model", promptVersion: "1", timestamp: "2026-12-20T10:00:00.000Z" };

function extracted(file: string, fields: InvoiceFields): SampleResult {
  const result: ExtractionResult = { ok: true, fields, rawOutput: "{}", metadata };
  return { set: "dev", file, result };
}

function failed(file: string): SampleResult {
  const result: ExtractionResult = {
    ok: false,
    flag: { code: "extraction_failed", severity: "hard", reason: "Could not reach the model." },
    rawOutput: null,
    metadata,
  };
  return { set: "dev", file, result };
}

describe("scoreSet", () => {
  it("scores a perfect extraction as every field correct", () => {
    const score = scoreSet([expected("inv-001.pdf")], [extracted("inv-001.pdf", FIELDS)]);

    expect(score.invoices).toBe(1);
    expect(score.mismatches).toEqual([]);
    expect(score.failures).toEqual([]);
    // 11 header fields, the line count, and 5 amounts on each of 2 lines.
    expect(score.overall).toEqual({ correct: 22, total: 22 });
    expect(score.fields.supplierName).toEqual({ correct: 1, total: 1 });
    expect(score.fields["lineItems.count"]).toEqual({ correct: 1, total: 1 });
    expect(score.fields["lineItems.net"]).toEqual({ correct: 2, total: 2 });
  });

  it("ignores case and whitespace in text fields", () => {
    const score = scoreSet(
      [expected("inv-001.pdf")],
      [
        extracted("inv-001.pdf", {
          ...FIELDS,
          supplierName: "  uab   TESTO tiekėjas ",
          invoiceNumber: "tt-2026/001",
        }),
      ],
    );

    expect(score.mismatches).toEqual([]);
    expect(score.overall).toEqual({ correct: 22, total: 22 });
  });

  it("does not forgive a different text or a missing value", () => {
    const score = scoreSet(
      [expected("inv-001.pdf")],
      [extracted("inv-001.pdf", { ...FIELDS, invoiceNumber: "TT-2026/0001", dueDate: null })],
    );

    expect(score.mismatches).toEqual([
      {
        file: "inv-001.pdf",
        field: "invoiceNumber",
        expected: "TT-2026/001",
        actual: "TT-2026/0001",
      },
      { file: "inv-001.pdf", field: "dueDate", expected: "2026-10-31", actual: null },
    ]);
  });

  it("counts a value the document doesn't show as correct when the model leaves it empty", () => {
    const noDueDate = { ...FIELDS, dueDate: null };
    const score = scoreSet(
      [expected("inv-001.pdf", noDueDate)],
      [extracted("inv-001.pdf", noDueDate)],
    );

    expect(score.fields.dueDate).toEqual({ correct: 1, total: 1 });
  });

  it("lists a wrong amount as a mismatch, by line", () => {
    const [first, second] = FIELDS.lineItems;
    const score = scoreSet(
      [expected("inv-001.pdf")],
      [
        extracted("inv-001.pdf", {
          ...FIELDS,
          grossTotal: 36301,
          lineItems: [first!, { ...second!, vatAmount: 420 }],
        }),
      ],
    );

    expect(score.mismatches).toEqual([
      { file: "inv-001.pdf", field: "grossTotal", expected: 36300, actual: 36301 },
      { file: "inv-001.pdf", field: "lineItems[1].vatAmount", expected: 4200, actual: 420 },
    ]);
    expect(score.fields.grossTotal).toEqual({ correct: 0, total: 1 });
    expect(score.fields["lineItems.vatAmount"]).toEqual({ correct: 1, total: 2 });
    expect(score.overall).toEqual({ correct: 20, total: 22 });
  });

  it("doesn't score line descriptions", () => {
    const [first, second] = FIELDS.lineItems;
    const score = scoreSet(
      [expected("inv-001.pdf")],
      [
        extracted("inv-001.pdf", {
          ...FIELDS,
          lineItems: [first!, { ...second!, description: "Table" }],
        }),
      ],
    );

    expect(score.mismatches).toEqual([]);
  });

  it("misses the line count and every amount of a line the model left out", () => {
    const [first] = FIELDS.lineItems;
    const score = scoreSet(
      [expected("inv-001.pdf")],
      [extracted("inv-001.pdf", { ...FIELDS, lineItems: [first!] })],
    );

    expect(score.fields["lineItems.count"]).toEqual({ correct: 0, total: 1 });
    expect(score.fields["lineItems.net"]).toEqual({ correct: 1, total: 2 });
    expect(score.mismatches).toContainEqual({
      file: "inv-001.pdf",
      field: "lineItems.count",
      expected: 2,
      actual: 1,
    });
    expect(score.mismatches).toContainEqual({
      file: "inv-001.pdf",
      field: "lineItems[1].net",
      expected: 20000,
      actual: null,
    });
    expect(score.overall).toEqual({ correct: 16, total: 22 });
  });

  it("misses only the line count when the model adds a line", () => {
    const extra = {
      description: "Extra",
      quantity: 1,
      unitPrice: 1,
      net: 1,
      vatRate: 21,
      vatAmount: 0,
    };
    const score = scoreSet(
      [expected("inv-001.pdf")],
      [extracted("inv-001.pdf", { ...FIELDS, lineItems: [...FIELDS.lineItems, extra] })],
    );

    expect(score.mismatches).toEqual([
      { file: "inv-001.pdf", field: "lineItems.count", expected: 2, actual: 3 },
    ]);
    expect(score.overall).toEqual({ correct: 21, total: 22 });
  });

  it("counts a failed extraction as a miss for every field and reports it", () => {
    const score = scoreSet(
      [expected("inv-001.pdf"), expected("inv-002.pdf")],
      [failed("inv-001.pdf"), extracted("inv-002.pdf", FIELDS)],
    );

    expect(score.invoices).toBe(2);
    expect(score.failures).toEqual([
      { file: "inv-001.pdf", code: "extraction_failed", reason: "Could not reach the model." },
    ]);
    expect(score.mismatches).toEqual([]);
    expect(score.fields.supplierName).toEqual({ correct: 1, total: 2 });
    expect(score.fields["lineItems.net"]).toEqual({ correct: 2, total: 4 });
    expect(score.overall).toEqual({ correct: 22, total: 44 });
  });

  it("misses even the fields a failed invoice leaves empty", () => {
    const noDueDate = { ...FIELDS, dueDate: null };
    const score = scoreSet([expected("inv-001.pdf", noDueDate)], [failed("inv-001.pdf")]);

    expect(score.fields.dueDate).toEqual({ correct: 0, total: 1 });
    expect(score.overall).toEqual({ correct: 0, total: 22 });
  });

  it("refuses results that don't line up with the expected values", () => {
    expect(() => scoreSet([expected("inv-001.pdf")], [])).toThrow("inv-001.pdf");
    expect(() =>
      scoreSet(
        [expected("inv-001.pdf")],
        [extracted("inv-001.pdf", FIELDS), extracted("inv-009.pdf", FIELDS)],
      ),
    ).toThrow("inv-009.pdf");
  });
});
