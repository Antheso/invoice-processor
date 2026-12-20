/**
 * One eval run: extract every sample first, and only then load the expected
 * values and score each set.
 */
import {
  SampleSetSchema,
  type ExpectedInvoice,
  type Extractor,
  type SampleSet,
} from "@invoice-processor/core";
import { extractSamples, type Sample, type SampleResult } from "./samples.ts";
import { scoreSet, type SetScore } from "./score.ts";

export type EvalRun = {
  results: SampleResult[];
  scores: Record<SampleSet, SetScore>;
};

export async function runEval(options: {
  extractor: Extractor;
  samples: readonly Sample[];
  /** Called only once every extraction has finished. */
  loadExpected: () => readonly ExpectedInvoice[];
  concurrency?: number;
  onResult?: (result: SampleResult) => void;
}): Promise<EvalRun> {
  const results = await extractSamples(options.extractor, options.samples, {
    concurrency: options.concurrency,
    onResult: options.onResult,
  });

  const expected = options.loadExpected();
  const scores = Object.fromEntries(
    SampleSetSchema.options.map((set) => [
      set,
      scoreSet(
        expected.filter((invoice) => invoice.set === set),
        results.filter((result) => result.set === set),
      ),
    ]),
  ) as Record<SampleSet, SetScore>;

  return { results, scores };
}
