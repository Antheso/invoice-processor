/**
 * What an eval run prints and saves. Holdout mismatches and failures go only
 * to the results file unless asked for, so they aren't seen while tuning the
 * prompt against the dev set.
 */
import type { Flag, InvoiceFields, SampleSet } from "@invoice-processor/core";
import type { EvalRun } from "./run-eval.ts";
import type { SetScore, Tally } from "./score.ts";

export type RunInfo = {
  model: string;
  promptVersion: string;
  startedAt: string;
  finishedAt: string;
  /** Where the results file is saved, as shown to the reader. */
  file: string;
  /** Print holdout mismatches and failures too. */
  showHoldout?: boolean;
};

const rate = ({ correct, total }: Tally) =>
  total === 0 ? "n/a" : `${((correct / total) * 100).toFixed(1)}%`;

const percent = (tally: Tally) => `${rate(tally)} (${tally.correct}/${tally.total})`;

const plural = (count: number, word: string, words = `${word}s`) =>
  `${count} ${count === 1 ? word : words}`;

const show = (value: unknown) => JSON.stringify(value) ?? "undefined";

function formatSet(set: SampleSet, score: SetScore, info: RunInfo): string[] {
  const lines = [
    `${set} (${plural(score.invoices, "invoice")}): ${rate(score.overall)} overall (${score.overall.correct}/${score.overall.total})`,
  ];
  const width = Math.max(...Object.keys(score.fields).map((field) => field.length));
  for (const [field, tally] of Object.entries(score.fields)) {
    lines.push(`  ${field.padEnd(width)}  ${percent(tally)}`);
  }

  if (set === "holdout" && !info.showHoldout) {
    if (score.mismatches.length > 0 || score.failures.length > 0) {
      lines.push(
        `  ${plural(score.mismatches.length, "mismatch", "mismatches")} and ` +
          `${plural(score.failures.length, "extraction failure")}, listed only in ${info.file} ` +
          `(pass --show-holdout to print them).`,
      );
    }
    return lines;
  }

  if (score.mismatches.length > 0) {
    lines.push(`  Mismatches (${score.mismatches.length}):`);
    for (const { file, field, expected, actual } of score.mismatches) {
      lines.push(`    ${file}  ${field}: expected ${show(expected)}, got ${show(actual)}`);
    }
  }
  if (score.failures.length > 0) {
    lines.push(`  Extraction failures (${score.failures.length}):`);
    for (const { file, code, reason } of score.failures) {
      lines.push(`    ${file}  ${code}: ${reason}`);
    }
  }
  return lines;
}

/** The printed summary of a run. */
export function formatReport(run: EvalRun, info: RunInfo): string {
  return [
    `Eval: ${info.model}, prompt version ${info.promptVersion}`,
    "",
    ...formatSet("dev", run.scores.dev, info),
    "",
    ...formatSet("holdout", run.scores.holdout, info),
    "",
    `Saved to ${info.file}`,
  ].join("\n");
}

export type ResultsFile = {
  model: string;
  promptVersion: string;
  startedAt: string;
  finishedAt: string;
  scores: Record<SampleSet, SetScore>;
  /** Each invoice's extraction as returned, for tracing a mismatch to the model or to normalization. */
  invoices: Array<{
    set: SampleSet;
    file: string;
    ok: boolean;
    fields: InvoiceFields | null;
    flag?: Flag;
    rawOutput: string | null;
  }>;
};

/** The saved record of a run: everything printed, plus holdout details and each invoice's output. */
export function resultsFile(run: EvalRun, info: RunInfo): ResultsFile {
  return {
    model: info.model,
    promptVersion: info.promptVersion,
    startedAt: info.startedAt,
    finishedAt: info.finishedAt,
    scores: run.scores,
    invoices: run.results.map(({ set, file, result }) =>
      result.ok
        ? { set, file, ok: true, fields: result.fields, rawOutput: result.rawOutput }
        : { set, file, ok: false, fields: null, flag: result.flag, rawOutput: result.rawOutput },
    ),
  };
}

/** `<timestamp>-<model>.json`, e.g. `2026-12-20T10-00-00Z-ollama-qwen3-vl-8b.json`. */
export function resultsFileName(startedAt: string, model: string): string {
  const time = startedAt.replace(/\.\d+Z$/, "Z").replaceAll(":", "-");
  const name = model.replace(/[^A-Za-z0-9._-]+/g, "-");
  return `${time}-${name}.json`;
}
