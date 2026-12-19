import { readFileSync } from "node:fs";
import path from "node:path";
import { ExpectedInvoiceSchema } from "@invoice-processor/core";
import { expect, it } from "vitest";
import { createExpectedValuesExtractor } from "./expected-values-extractor.ts";

const rootDir = path.resolve(import.meta.dirname, "../../..");
const samplesDir = path.join(rootDir, "data/samples");
const expectedDir = path.join(rootDir, "evals/expected");

const extractor = createExpectedValuesExtractor({ samplesDir, expectedDir });

it("answers a sample PDF with its expected fields, from the bytes alone", async () => {
  const [first] = ExpectedInvoiceSchema.array().parse(
    JSON.parse(readFileSync(path.join(expectedDir, "dev.json"), "utf8")),
  );
  if (!first) throw new Error("No dev samples");
  const pdf = readFileSync(path.join(samplesDir, "dev", first.file));

  const result = await extractor.extract(new Uint8Array(pdf));

  expect(result).toMatchObject({ ok: true, fields: first.fields });
  expect(result.metadata.model).toBe("expected-values-stub");
});

it("fails an unknown PDF with a hard extraction_failed flag instead of throwing", async () => {
  const result = await extractor.extract(new TextEncoder().encode("%PDF-1.4 not a sample"));

  expect(result).toMatchObject({
    ok: false,
    flag: { code: "extraction_failed", severity: "hard" },
    rawOutput: null,
  });
});
