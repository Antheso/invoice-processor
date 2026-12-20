import { createHash, randomUUID } from "node:crypto";
import { postInvoice, type AccountingClient } from "../accounting.ts";
import type { ExtractionResult, Extractor } from "../extraction/extractor.ts";
import { PROMPT_VERSION } from "../extraction/prompt.ts";
import type { InvoiceStatus } from "../invoice.ts";
import { rules as defaultRules, runRules, type Rule } from "../rules/index.ts";
import type { Store } from "../store/index.ts";
import { listInboxPdfs, readInboxPdf } from "./inbox.ts";
import type { PipelineSummary, ProcessedFile, SkippedFile } from "./summary.ts";

/** How many invoices are extracted at the same time by default. */
export const DEFAULT_CONCURRENCY = 3;

export type PipelineOptions = {
  store: Store;
  extractor: Extractor;
  /** The company the inbox belongs to; it must exist in the store. */
  companyId: string;
  /** The input folder; only PDFs directly inside it are read. */
  inboxDir: string;
  /** Where invoices without flags are posted. */
  accounting: AccountingClient;
  /** Maximum concurrent extractions (default 3). */
  concurrency?: number;
  /** The rules to run (default: all of them). */
  rules?: readonly Rule[];
};

export type { PipelineSummary, ProcessedFile, SkippedFile } from "./summary.ts";

/** Runs `work` over the items with at most `limit` running at once. */
function mapConcurrent<T, R>(
  items: readonly T[],
  limit: number,
  work: (item: T) => Promise<R>,
): Promise<R>[] {
  let running = 0;
  const waiting: Array<() => void> = [];
  const slot = async () => {
    if (running >= limit) await new Promise<void>((resolve) => waiting.push(resolve));
    running++;
  };
  const release = () => {
    running--;
    waiting.shift()?.();
  };
  return items.map(async (item) => {
    await slot();
    try {
      return await work(item);
    } finally {
      release();
    }
  });
}

/** The extractor never throws by contract; if one does, it counts as a failed extraction. */
async function extractSafely(extractor: Extractor, pdf: Uint8Array): Promise<ExtractionResult> {
  try {
    return await extractor.extract(pdf);
  } catch (error) {
    return {
      ok: false,
      flag: {
        code: "extraction_failed",
        severity: "hard",
        reason: `Extraction failed: ${error instanceof Error ? error.message : String(error)}`,
      },
      rawOutput: null,
      metadata: {
        model: "unknown",
        promptVersion: PROMPT_VERSION,
        timestamp: new Date().toISOString(),
      },
    };
  }
}

/**
 * Processes every new PDF in the inbox for one company: extracts it, runs the
 * rules, posts an invoice without flags through the accounting client, and
 * stores the invoice with its original extraction: `posted`, or `flagged`
 * (a failed posting adds `posting_failed`). Files whose
 * SHA-256 was already processed for the company are skipped.
 *
 * Files are handled in file-name order. Extraction runs concurrently, but
 * invoices are stored (and rules see earlier invoices) strictly in that
 * order, so results don't depend on which extraction finishes first.
 *
 * An invoice is posted before it is stored (under the id it will be stored
 * with), so it is never stored as `posted` without a ledger entry. Should the
 * process stop in between, the next run extracts the file again and the ERP
 * refuses the repeat as a duplicate, which flags it for review.
 */
export async function runPipeline(options: PipelineOptions): Promise<PipelineSummary> {
  const { store, extractor, companyId, inboxDir, accounting } = options;
  const company = store.getCompany(companyId);
  if (!company) throw new Error(`Unknown company: ${companyId}`);
  const suppliers = store.listSuppliers(companyId);

  const skipped: SkippedFile[] = [];
  const toProcess: Array<{ fileName: string; sha256: string; pdf: Uint8Array }> = [];
  const seen = new Set<string>();
  for (const fileName of listInboxPdfs(inboxDir)) {
    let pdf: Uint8Array;
    try {
      pdf = readInboxPdf(inboxDir, fileName);
    } catch {
      skipped.push({ fileName, reason: "unreadable" });
      continue;
    }
    const sha256 = createHash("sha256").update(pdf).digest("hex");
    if (seen.has(sha256) || store.hasProcessedHash(companyId, sha256)) {
      skipped.push({ fileName, reason: "already_processed" });
      continue;
    }
    seen.add(sha256);
    toProcess.push({ fileName, sha256, pdf });
  }

  const extractions = mapConcurrent(toProcess, options.concurrency ?? DEFAULT_CONCURRENCY, (file) =>
    extractSafely(extractor, file.pdf),
  );

  const processed: ProcessedFile[] = [];
  for (const [index, file] of toProcess.entries()) {
    const result = await extractions[index]!;
    const flags = result.ok
      ? runRules(
          result.fields,
          { company, suppliers, existingInvoices: store.listInvoices(companyId) },
          options.rules ?? defaultRules,
        )
      : [result.flag];
    const id = randomUUID();
    let status: InvoiceStatus = "flagged";
    if (result.ok && flags.length === 0) {
      const outcome = await postInvoice(
        accounting,
        { companyId, id, fields: result.fields },
        suppliers,
      );
      status = outcome.status;
      if (outcome.status === "flagged") flags.push(outcome.flag);
    }
    const invoice = store.insertInvoice(companyId, {
      id,
      fileName: file.fileName,
      sha256: file.sha256,
      fields: result.ok ? result.fields : null,
      status,
      flags,
      extraction: { rawOutput: result.rawOutput, metadata: result.metadata },
    });
    processed.push({ fileName: file.fileName, invoiceId: invoice.id, status, flags });
  }

  return { processed, skipped };
}

/** The summary the `pipeline` command prints. */
export function formatSummary(summary: PipelineSummary): string {
  const posted = summary.processed.filter((file) => file.status === "posted");
  const flagged = summary.processed.filter((file) => file.status === "flagged");
  return [
    `Processed: ${summary.processed.length}`,
    `Skipped: ${summary.skipped.length}`,
    ...summary.skipped
      .filter((file) => file.reason !== "already_processed")
      .map((file) => `  ${file.fileName}: ${file.reason}`),
    `Posted: ${posted.length}`,
    ...posted.map((file) => `  ${file.fileName}`),
    `Flagged: ${flagged.length}`,
    ...flagged.flatMap((file) =>
      file.flags.map(
        (flag) => `  ${file.fileName}: ${flag.code} (${flag.severity}) ${flag.reason}`,
      ),
    ),
  ].join("\n");
}
