/**
 * The MCP server reaches invoices through the HTTP API only: none of its
 * modules, nor anything they import at runtime, opens the store, the
 * pipeline, the ledger or SQLite.
 */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";

const FORBIDDEN = [
  "@invoice-processor/core/store",
  "@invoice-processor/core/pipeline",
  "node:sqlite",
  "mock-erp/ledger.ts",
];

/**
 * The runtime imports of a module: `import … from`, `export … from`, bare
 * `import "…"` and `import("…")`. `import type` / `export type` are erased, so skipped.
 */
function runtimeImports(file: string): string[] {
  const source = readFileSync(file, "utf8");
  const pattern =
    /^\s*(?:import|export)\s+(?!type\s)(?:[^"';]*?\sfrom\s+)?"([^"]+)"|\bimport\(\s*"([^"]+)"\s*\)/gm;
  return [...source.matchAll(pattern)].map((match) => (match[1] ?? match[2])!);
}

/** Every module reachable from `entry` through relative runtime imports, with its imports. */
function importGraph(entry: string): Map<string, string[]> {
  const graph = new Map<string, string[]>();
  const pending = [entry];
  while (pending.length > 0) {
    const file = pending.pop()!;
    if (graph.has(file)) continue;
    const imports = runtimeImports(file);
    graph.set(file, imports);
    for (const specifier of imports) {
      if (specifier.startsWith(".")) pending.push(path.resolve(path.dirname(file), specifier));
    }
  }
  return graph;
}

it("the MCP modules import nothing that touches the database", () => {
  const dir = import.meta.dirname;
  const modules = readdirSync(dir).filter(
    (name) => name.endsWith(".ts") && !name.includes(".test."),
  );
  expect(modules).toContain("main.ts");

  for (const module of modules) {
    for (const [file, imports] of importGraph(path.join(dir, module))) {
      for (const specifier of imports) {
        const resolved = specifier.startsWith(".")
          ? path.resolve(path.dirname(file), specifier)
          : specifier;
        for (const forbidden of FORBIDDEN) {
          expect(
            resolved.endsWith(forbidden) || resolved === forbidden,
            `${file} → ${specifier}`,
          ).toBe(false);
        }
      }
    }
  }
});
