import type { ExpectedInvoice, ExtractionResult, InvoiceFields } from "@invoice-processor/core";
import { describe, expect, it } from "vitest";
import { runEval } from "./run-eval.ts";
import type { Sample } from "./samples.ts";

const FIELDS: InvoiceFields = {
  supplierName: "UAB Testo tiekėjas",
  supplierVatNumber: "LT123456789",
  buyerName: "UAB Pirkėjas",
  buyerVatNumber: "LT987654321",
  invoiceNumber: "TT-1",
  issueDate: "2026-10-01",
  dueDate: null,
  currency: "EUR",
  lineItems: [],
  netTotal: 100,
  vatTotal: 21,
  grossTotal: 121,
};

const SAMPLES: Sample[] = [
  { set: "dev", file: "inv-001.pdf", pdf: new Uint8Array([1]) },
  { set: "dev", file: "inv-002.pdf", pdf: new Uint8Array([2]) },
  { set: "holdout", file: "inv-003.pdf", pdf: new Uint8Array([3]) },
];

const EXPECTED: ExpectedInvoice[] = SAMPLES.map(({ set, file }) => ({
  file,
  set,
  fields: FIELDS,
  expectedFlags: [],
}));

const metadata = { model: "fake", promptVersion: "1", timestamp: "2026-12-20T10:00:00.000Z" };

/** Answers every PDF with FIELDS after a delay that shrinks with each call, so they finish out of order. */
function fakeExtractor() {
  const calls: unknown[][] = [];
  let pending = 0;
  let finished = 0;
  return {
    calls,
    get finished() {
      return finished;
    },
    get pending() {
      return pending;
    },
    async extract(...args: unknown[]): Promise<ExtractionResult> {
      calls.push(args);
      pending += 1;
      await new Promise((resolve) => setTimeout(resolve, 30 - calls.length * 10));
      pending -= 1;
      finished += 1;
      return { ok: true, fields: FIELDS, rawOutput: "{}", metadata };
    },
  };
}

describe("runEval", () => {
  it("loads the expected values only after every extraction has finished", async () => {
    const extractor = fakeExtractor();
    const finishedAtEachLoad: number[] = [];

    await runEval({
      extractor,
      samples: SAMPLES,
      concurrency: 3,
      loadExpected: () => {
        finishedAtEachLoad.push(extractor.finished);
        return EXPECTED;
      },
    });

    expect(finishedAtEachLoad).toEqual([SAMPLES.length]);
  });

  it("gives the extractor only the PDF bytes", async () => {
    const extractor = fakeExtractor();

    await runEval({ extractor, samples: SAMPLES, loadExpected: () => EXPECTED });

    expect(extractor.calls).toEqual(SAMPLES.map((sample) => [sample.pdf]));
  });

  it("keeps the results in sample order and scores dev and holdout apart", async () => {
    const run = await runEval({
      extractor: fakeExtractor(),
      samples: SAMPLES,
      concurrency: 3,
      loadExpected: () => EXPECTED,
    });

    expect(run.results.map((result) => result.file)).toEqual([
      "inv-001.pdf",
      "inv-002.pdf",
      "inv-003.pdf",
    ]);
    expect(run.scores.dev.invoices).toBe(2);
    expect(run.scores.holdout.invoices).toBe(1);
    expect(run.scores.dev.overall).toEqual({ correct: 24, total: 24 });
  });

  it("counts an extractor that throws as a failed extraction and goes on with the rest", async () => {
    const extractor = fakeExtractor();
    const flaky = {
      async extract(pdf: Uint8Array) {
        if (pdf[0] === 2) throw new Error("socket hang up");
        return extractor.extract(pdf);
      },
    };

    const run = await runEval({ extractor: flaky, samples: SAMPLES, loadExpected: () => EXPECTED });

    expect(run.scores.dev.failures).toEqual([
      {
        file: "inv-002.pdf",
        code: "extraction_failed",
        reason: "The extractor threw an error: socket hang up",
      },
    ]);
    expect(run.scores.holdout.failures).toEqual([]);
  });

  it("runs no more extractions at once than the concurrency allows", async () => {
    const extractor = fakeExtractor();
    let mostAtOnce = 0;
    const watched = {
      async extract(pdf: Uint8Array) {
        const result = extractor.extract(pdf);
        mostAtOnce = Math.max(mostAtOnce, extractor.pending);
        return result;
      },
    };

    await runEval({
      extractor: watched,
      samples: SAMPLES,
      concurrency: 2,
      loadExpected: () => EXPECTED,
    });

    expect(mostAtOnce).toBe(2);
  });
});
