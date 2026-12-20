/**
 * The extraction side of the eval: reads the sample PDFs and runs the
 * extractor on them. It never imports or reads the expected values
 * (`boundaries.test.ts` checks), so nothing about the answers can reach the
 * model.
 */
import type { ExtractionResult, Extractor, SampleSet } from "@invoice-processor/core";
import { SampleSetSchema } from "@invoice-processor/core";
import { listInboxPdfs, readInboxPdf } from "@invoice-processor/core/pipeline";
import path from "node:path";

/** One sample PDF; its file name and set are for reporting only and never reach the extractor. */
export type Sample = { set: SampleSet; file: string; pdf: Uint8Array };

/** What the extractor returned for one sample PDF. */
export type SampleResult = { set: SampleSet; file: string; result: ExtractionResult };

/** Every PDF in `<samplesDir>/dev` and `<samplesDir>/holdout`, dev first, by file name. */
export function listSamples(samplesDir: string): Sample[] {
  return SampleSetSchema.options.flatMap((set) => {
    const dir = path.join(samplesDir, set);
    return listInboxPdfs(dir).map((file) => ({ set, file, pdf: readInboxPdf(dir, file) }));
  });
}

/**
 * An extractor reports a bad document or an API error as a failure; one that
 * throws has a bug. The eval counts that as a failed extraction too, so one
 * bad call doesn't throw away the rest of a long run.
 */
async function extractSafely(extractor: Extractor, pdf: Uint8Array): Promise<ExtractionResult> {
  try {
    return await extractor.extract(pdf);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    return {
      ok: false,
      flag: {
        code: "extraction_failed",
        severity: "hard",
        reason: `The extractor threw an error: ${detail}`,
      },
      rawOutput: null,
      metadata: { model: "unknown", promptVersion: "unknown", timestamp: new Date().toISOString() },
    };
  }
}

/**
 * Runs the extractor on every sample, at most `concurrency` at once, and
 * returns the results in sample order. Only the PDF bytes go to the
 * extractor. `onResult` is called as each one finishes, for progress.
 */
export async function extractSamples(
  extractor: Extractor,
  samples: readonly Sample[],
  options: { concurrency?: number; onResult?: (result: SampleResult) => void } = {},
): Promise<SampleResult[]> {
  const concurrency = Math.max(1, options.concurrency ?? 1);
  const results: SampleResult[] = new Array(samples.length);
  let next = 0;
  async function worker() {
    while (next < samples.length) {
      const index = next++;
      const { set, file, pdf } = samples[index]!;
      const result = { set, file, result: await extractSafely(extractor, pdf) };
      results[index] = result;
      options.onResult?.(result);
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, samples.length) }, worker));
  return results;
}
