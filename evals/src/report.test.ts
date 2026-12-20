import { describe, expect, it } from "vitest";
import { formatReport, resultsFile, resultsFileName } from "./report.ts";
import type { EvalRun } from "./run-eval.ts";
import type { SetScore } from "./score.ts";
import type { Flag } from "@invoice-processor/core";

const metadata = {
  model: "ollama/qwen3-vl:8b",
  promptVersion: "3",
  timestamp: "2026-12-20T10:00:00.000Z",
};

const FLAG: Flag = { code: "extraction_failed", severity: "hard", reason: "Ollama timed out." };

const dev: SetScore = {
  invoices: 2,
  overall: { correct: 3, total: 4 },
  fields: {
    grossTotal: { correct: 1, total: 2 },
    "lineItems.count": { correct: 2, total: 2 },
  },
  mismatches: [{ file: "inv-001.pdf", field: "grossTotal", expected: 36300, actual: 36301 }],
  failures: [{ file: "inv-002.pdf", code: "extraction_failed", reason: "Ollama timed out." }],
};

const holdout: SetScore = {
  invoices: 1,
  overall: { correct: 1, total: 2 },
  fields: {
    grossTotal: { correct: 0, total: 1 },
    "lineItems.count": { correct: 1, total: 1 },
  },
  mismatches: [{ file: "inv-014.pdf", field: "grossTotal", expected: 98765, actual: 12345 }],
  failures: [
    { file: "inv-015.pdf", code: "extraction_invalid", reason: "Holdout output was cut off." },
  ],
};

const RUN: EvalRun = {
  results: [
    {
      set: "dev",
      file: "inv-001.pdf",
      result: { ok: false, flag: FLAG, rawOutput: '{"partial":', metadata },
    },
  ],
  scores: { dev, holdout },
};

const INFO = {
  model: "ollama/qwen3-vl:8b",
  promptVersion: "3",
  startedAt: "2026-12-20T10:00:00.000Z",
  finishedAt: "2026-12-20T10:05:00.000Z",
  file: "evals/results/2026-12-20T10-00-00Z-ollama-qwen3-vl-8b.json",
};

describe("formatReport", () => {
  it("prints per-field and overall accuracy for each set", () => {
    const report = formatReport(RUN, INFO);

    expect(report).toContain("ollama/qwen3-vl:8b");
    expect(report).toMatch(/dev \(2 invoices\): 75\.0% overall \(3\/4\)/);
    expect(report).toMatch(/holdout \(1 invoice\): 50\.0% overall \(1\/2\)/);
    expect(report).toMatch(/grossTotal\s+50\.0% \(1\/2\)/);
    expect(report).toMatch(/lineItems\.count\s+100\.0% \(2\/2\)/);
  });

  it("lists every dev mismatch and failure", () => {
    const report = formatReport(RUN, INFO);

    expect(report).toMatch(/inv-001\.pdf\s+grossTotal: expected 36300, got 36301/);
    expect(report).toMatch(/inv-002\.pdf\s+extraction_failed: Ollama timed out\./);
  });

  it("keeps holdout mismatches and failures out of the printout by default", () => {
    const report = formatReport(RUN, INFO);

    expect(report).not.toContain("inv-014.pdf");
    expect(report).not.toContain("98765");
    expect(report).not.toContain("inv-015.pdf");
    expect(report).not.toContain("Holdout output was cut off.");
    expect(report).toContain("1 mismatch and 1 extraction failure, listed only in");
    expect(report).toContain(INFO.file);
  });

  it("prints holdout mismatches when asked", () => {
    const report = formatReport(RUN, { ...INFO, showHoldout: true });

    expect(report).toMatch(/inv-014\.pdf\s+grossTotal: expected 98765, got 12345/);
    expect(report).toMatch(/inv-015\.pdf\s+extraction_invalid: Holdout output was cut off\./);
  });
});

describe("resultsFile", () => {
  it("records the model, the prompt version, both sets' scores and each invoice's output", () => {
    const saved = resultsFile(RUN, INFO);

    expect(saved).toMatchObject({
      model: "ollama/qwen3-vl:8b",
      promptVersion: "3",
      startedAt: INFO.startedAt,
      finishedAt: INFO.finishedAt,
      scores: { dev, holdout },
    });
    expect(saved.invoices).toEqual([
      {
        set: "dev",
        file: "inv-001.pdf",
        ok: false,
        fields: null,
        flag: FLAG,
        rawOutput: '{"partial":',
      },
    ]);
  });
});

describe("resultsFileName", () => {
  it("names the file by start time and model, with no characters a file system might refuse", () => {
    expect(resultsFileName("2026-12-20T10:00:00.123Z", "ollama/qwen3-vl:8b")).toBe(
      "2026-12-20T10-00-00Z-ollama-qwen3-vl-8b.json",
    );
    expect(resultsFileName("2026-12-20T10:00:00.000Z", "claude-sonnet-5-5")).toBe(
      "2026-12-20T10-00-00Z-claude-sonnet-5-5.json",
    );
  });
});
