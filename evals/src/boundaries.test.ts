/**
 * The extraction side of the eval never sees the answers: `samples.ts`, and
 * everything it imports at runtime, neither imports the scoring or
 * expected-values modules nor names the expected-values files.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";

const FORBIDDEN_IMPORTS = ["score.ts", "expected.ts", "run-eval.ts"];
const FORBIDDEN_TEXT = ["evals/expected", "dev.json", "holdout.json", "ExpectedInvoice"];

/**
 * The runtime imports of a module: `import … from`, `export … from`, bare
 * `import "…"` and `import("…")`. `import type` / `export type` are erased, so skipped.
 */
function runtimeImports(source: string): string[] {
  const pattern =
    /^\s*(?:import|export)\s+(?!type\s)(?:[^"';]*?\sfrom\s+)?"([^"]+)"|\bimport\(\s*"([^"]+)"\s*\)/gm;
  return [...source.matchAll(pattern)].map((match) => (match[1] ?? match[2])!);
}

/** Every local module reachable from `entry` through relative runtime imports, with its source. */
function localModules(entry: string): Map<string, string> {
  const modules = new Map<string, string>();
  const pending = [entry];
  while (pending.length > 0) {
    const file = pending.pop()!;
    if (modules.has(file)) continue;
    const source = readFileSync(file, "utf8");
    modules.set(file, source);
    for (const specifier of runtimeImports(source)) {
      if (specifier.startsWith(".")) pending.push(path.resolve(path.dirname(file), specifier));
    }
  }
  return modules;
}

it("the extraction side of the eval neither imports nor reads the expected values", () => {
  const modules = localModules(path.join(import.meta.dirname, "samples.ts"));
  expect(modules.size).toBeGreaterThan(0);

  for (const [file, source] of modules) {
    for (const forbidden of FORBIDDEN_IMPORTS) {
      expect(path.basename(file), `samples.ts reaches ${file}`).not.toBe(forbidden);
    }
    // Types are erased, but naming the answers' shape is still a smell here.
    for (const text of FORBIDDEN_TEXT) {
      expect(source.includes(text), `${file} mentions ${text}`).toBe(false);
    }
  }
});
