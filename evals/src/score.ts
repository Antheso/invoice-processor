/**
 * Scores extractions against the expected values. This module and
 * `expected.ts` are the only ones that know the answers; the extraction side
 * of the eval (`samples.ts`, `run-eval.ts`) never imports them.
 */
import type {
  ExpectedInvoice,
  ExtractionResult,
  InvoiceFields,
  LineItem,
  SampleSet,
} from "@invoice-processor/core";

/** What the extractor returned for one sample PDF. */
export type SampleResult = { set: SampleSet; file: string; result: ExtractionResult };

export type Tally = { correct: number; total: number };

export type Mismatch = {
  file: string;
  /** e.g. `grossTotal`, `lineItems.count`, `lineItems[1].net` */
  field: string;
  expected: unknown;
  actual: unknown;
};

export type Failure = { file: string; code: string; reason: string };

export type SetScore = {
  invoices: number;
  overall: Tally;
  /** Keyed by header field, `lineItems.count`, and `lineItems.<amount>` across all lines. */
  fields: Record<string, Tally>;
  mismatches: Mismatch[];
  failures: Failure[];
};

const HEADER_FIELDS = [
  "supplierName",
  "supplierVatNumber",
  "buyerName",
  "buyerVatNumber",
  "invoiceNumber",
  "issueDate",
  "dueDate",
  "currency",
  "netTotal",
  "vatTotal",
  "grossTotal",
] as const satisfies readonly (keyof InvoiceFields)[];

const LINE_AMOUNTS = [
  "quantity",
  "unitPrice",
  "net",
  "vatRate",
  "vatAmount",
] as const satisfies readonly (keyof LineItem)[];

/** Strings compare without regard to case, Unicode form or runs of whitespace; other values exactly. */
function normalize(value: unknown): unknown {
  if (typeof value !== "string") return value;
  return value.normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase();
}

function same(expected: unknown, actual: unknown): boolean {
  return normalize(expected) === normalize(actual);
}

/**
 * Scores one sample set. Every expected invoice needs exactly one result and
 * vice versa; a failed extraction counts as a miss for every field of its
 * invoice and is listed under `failures` instead of `mismatches`.
 */
export function scoreSet(
  expected: readonly ExpectedInvoice[],
  results: readonly SampleResult[],
): SetScore {
  const resultsByFile = new Map(results.map((sample) => [sample.file, sample]));
  for (const sample of results) {
    if (!expected.some((invoice) => invoice.file === sample.file)) {
      throw new Error(`No expected values for ${sample.file}`);
    }
  }

  const score: SetScore = {
    invoices: expected.length,
    overall: { correct: 0, total: 0 },
    fields: {},
    mismatches: [],
    failures: [],
  };
  const count = (field: string, correct: boolean) => {
    const tally = (score.fields[field] ??= { correct: 0, total: 0 });
    tally.total += 1;
    score.overall.total += 1;
    if (correct) {
      tally.correct += 1;
      score.overall.correct += 1;
    }
  };

  for (const invoice of expected) {
    const sample = resultsByFile.get(invoice.file);
    if (!sample) throw new Error(`No extraction result for ${invoice.file}`);
    const want = invoice.fields;

    if (!sample.result.ok) {
      const { code, reason } = sample.result.flag;
      score.failures.push({ file: invoice.file, code, reason });
      for (const field of HEADER_FIELDS) count(field, false);
      count("lineItems.count", false);
      for (let i = 0; i < want.lineItems.length; i++) {
        for (const amount of LINE_AMOUNTS) count(`lineItems.${amount}`, false);
      }
      continue;
    }

    const got = sample.result.fields;
    const check = (
      scoreField: string,
      field: string,
      expectedValue: unknown,
      actualValue: unknown,
    ) => {
      const ok = same(expectedValue, actualValue);
      count(scoreField, ok);
      if (!ok) {
        score.mismatches.push({
          file: invoice.file,
          field,
          expected: expectedValue,
          actual: actualValue,
        });
      }
    };

    for (const field of HEADER_FIELDS) check(field, field, want[field], got[field]);
    check("lineItems.count", "lineItems.count", want.lineItems.length, got.lineItems.length);
    for (const [i, line] of want.lineItems.entries()) {
      const actualLine = got.lineItems[i];
      for (const amount of LINE_AMOUNTS) {
        check(
          `lineItems.${amount}`,
          `lineItems[${i}].${amount}`,
          line[amount],
          actualLine?.[amount] ?? null,
        );
      }
    }
  }

  return score;
}
