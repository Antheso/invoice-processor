import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { inflateSync } from "node:zlib";
import { beforeAll, describe, expect, it } from "vitest";
import { CompanySchema, SupplierSchema, type Supplier } from "../company.ts";
import type { InvoiceFields } from "../invoice.ts";
import { invoiceSpecs } from "./data.ts";
import { ExpectedInvoiceSchema, type ExpectedInvoice } from "./expected.ts";
import { generateSamples, samplePaths } from "./generate.ts";

const rootDir = path.resolve(import.meta.dirname, "../../../..");
const sets = ["dev", "holdout"] as const;

async function readJson(relative: string): Promise<unknown> {
  return JSON.parse(await readFile(path.join(rootDir, relative), "utf8"));
}

async function committedPdfs(): Promise<{ set: string; file: string; bytes: Buffer }[]> {
  const pdfs = [];
  for (const set of sets) {
    const dir = path.join(rootDir, samplePaths.pdfDir(set));
    for (const file of (await readdir(dir)).sort()) {
      pdfs.push({ set, file, bytes: await readFile(path.join(dir, file)) });
    }
  }
  return pdfs;
}

/** The keys of the PDF's document information dictionary, plus whether it has an XMP stream. */
function pdfMetadata(bytes: Buffer): { infoKeys: string[]; hasXmp: boolean } {
  const text = bytes.toString("latin1");
  const infoRef = /trailer\s*<<[\s\S]*?\/Info (\d+) 0 R/.exec(text);
  let infoKeys: string[] = [];
  if (infoRef) {
    const object = new RegExp(`\\n${infoRef[1]} 0 obj\\s*<<([\\s\\S]*?)>>\\s*endobj`).exec(text);
    if (!object) throw new Error("Info object not found");
    infoKeys = [...(object[1] ?? "").matchAll(/\/(\w+)/g)].map((m) => m[1] ?? "");
  }
  return { infoKeys, hasXmp: /\/Type \/Metadata/.test(text) };
}

/** The characters the PDF's embedded fonts map glyphs to (from their ToUnicode CMaps). */
function fontCharacters(bytes: Buffer): Set<string> {
  const characters = new Set<string>();
  const text = bytes.toString("latin1");
  for (const match of text.matchAll(/stream\n([\s\S]*?)\nendstream/g)) {
    let content: string;
    try {
      content = inflateSync(Buffer.from(match[1] ?? "", "latin1")).toString("latin1");
    } catch {
      continue;
    }
    if (!content.includes("begincmap")) continue;
    for (const hex of content.matchAll(/<([0-9a-fA-F]{4})>/g)) {
      characters.add(String.fromCharCode(parseInt(hex[1] ?? "", 16)));
    }
  }
  return characters;
}

const normalizeKey = (value: string) => value.trim().toUpperCase().replace(/[\s-]/g, "");

const vatFormats: Record<string, RegExp> = {
  LT: /^LT(\d{9}|\d{12})$/,
  LV: /^LV\d{11}$/,
  PL: /^PL\d{10}$/,
};
const hasValidVatFormat = (vat: string) => vatFormats[vat.slice(0, 2)]?.test(vat) ?? false;

/** Totals checks from the spec's `totals_mismatch` rule. */
function totalsAddUp(fields: InvoiceFields): boolean {
  const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
  const lines = fields.lineItems;
  const linesOk = lines.every(
    (l) =>
      Math.abs(l.vatAmount - (l.net * l.vatRate) / 100) <= 1 &&
      Math.abs(l.net - l.quantity * l.unitPrice) <= 1,
  );
  const { netTotal, vatTotal, grossTotal } = fields;
  if (netTotal === null || vatTotal === null || grossTotal === null) return false;
  return (
    linesOk &&
    Math.abs(netTotal - sum(lines.map((l) => l.net))) <= 2 &&
    Math.abs(vatTotal - sum(lines.map((l) => l.vatAmount))) <= 2 &&
    netTotal + vatTotal === grossTotal
  );
}

describe("sample invoice generator", () => {
  it("produces the same bytes on every run", async () => {
    const [first, second] = [await generateSamples(), await generateSamples()];
    expect([...first.keys()]).toEqual([...second.keys()]);
    for (const [file, bytes] of first) expect(second.get(file)?.equals(bytes), file).toBe(true);
  });

  it("matches the committed output (run `pnpm run generate-samples` after changing it)", async () => {
    const generated = await generateSamples();
    for (const [relative, bytes] of generated) {
      const committed = await readFile(path.join(rootDir, relative));
      expect(committed.equals(bytes), relative).toBe(true);
    }
    const committedPdfPaths = (await committedPdfs()).map(
      (p) => `${samplePaths.pdfDir(p.set as "dev")}/${p.file}`,
    );
    expect(committedPdfPaths.sort()).toEqual(
      [...generated.keys()].filter((k) => k.endsWith(".pdf")).sort(),
    );
  });
});

describe("committed sample set", () => {
  let expected: ExpectedInvoice[];
  let suppliers: Supplier[];
  let companyVat: string;

  beforeAll(async () => {
    expected = [];
    for (const set of sets) {
      const records = ExpectedInvoiceSchema.array().parse(
        await readJson(samplePaths.expected(set)),
      );
      for (const record of records) expect(record.set).toBe(set);
      expected.push(...records);
    }
    suppliers = SupplierSchema.array().parse(await readJson(samplePaths.suppliers));
    companyVat = CompanySchema.parse(await readJson(samplePaths.company)).vatNumber;
  });

  it("has 10-15 invoices: ~10 dev and ~5 holdout", () => {
    expect(expected.length).toBeGreaterThanOrEqual(10);
    expect(expected.length).toBeLessThanOrEqual(15);
    expect(expected.filter((e) => e.set === "dev")).toHaveLength(10);
    expect(expected.filter((e) => e.set === "holdout")).toHaveLength(5);
  });

  it("uses neutral file names and has one expected record per PDF", async () => {
    const pdfs = await committedPdfs();
    for (const { file } of pdfs) expect(file).toMatch(/^inv-\d{3}\.pdf$/);
    expect(pdfs.map((p) => `${p.set}/${p.file}`).sort()).toEqual(
      expected.map((e) => `${e.set}/${e.file}`).sort(),
    );
  });

  it("carries no metadata in any PDF", async () => {
    const pdfs = await committedPdfs();
    expect(pdfs.length).toBeGreaterThan(0);
    for (const { file, bytes } of pdfs) {
      expect(pdfMetadata(bytes), file).toEqual({ infoKeys: [], hasXmp: false });
    }
  });

  it("embeds the Noto Sans font in every PDF", async () => {
    for (const { file, bytes } of await committedPdfs()) {
      const text = bytes.toString("latin1");
      expect(text, file).toMatch(/\/BaseFont \/[A-Z]{6}\+NotoSans-Regular/);
      expect(text, file).toContain("/FontFile2");
    }
  });

  it("contains glyphs for every Lithuanian letter", async () => {
    const characters = new Set<string>();
    for (const { bytes } of await committedPdfs()) {
      for (const c of fontCharacters(bytes)) characters.add(c);
    }
    for (const letter of "ąčęėįšųūžĄČĘĖĮŠŲŪŽ".split("").filter((c) => c === c.toLowerCase())) {
      expect(characters.has(letter), letter).toBe(true);
    }
  });

  it("has amounts that add up on every invoice not expected to be totals_mismatch", () => {
    for (const { file, fields, expectedFlags } of expected) {
      expect(totalsAddUp(fields), file).toBe(!expectedFlags.includes("totals_mismatch"));
      expect(fields.currency, file).toBe("EUR");
    }
  });

  it("addresses every invoice to the seeded company except the one wrong_buyer invoice", () => {
    const misrouted = expected.filter((e) => e.fields.buyerVatNumber !== companyVat);
    expect(misrouted).toHaveLength(1);
    expect(misrouted[0]?.expectedFlags).toEqual(["wrong_buyer"]);
  });

  it("covers every deliberate problem, consistent with the data", () => {
    const withFlag = (flag: string) =>
      expected.filter((e) => e.expectedFlags.includes(flag as never));
    const seededVats = new Set(suppliers.map((s) => s.vatNumber));

    for (const e of withFlag("missing_vat_number")) expect(e.fields.supplierVatNumber).toBeNull();
    for (const e of withFlag("invalid_vat_format")) {
      expect(hasValidVatFormat(e.fields.supplierVatNumber ?? "")).toBe(false);
    }
    for (const e of expected) {
      const vat = e.fields.supplierVatNumber;
      if (vat !== null && !e.expectedFlags.includes("invalid_vat_format"))
        expect(hasValidVatFormat(vat), e.file).toBe(true);
      const known = vat !== null && seededVats.has(vat);
      expect(known, e.file).toBe(!e.expectedFlags.includes("unknown_supplier"));
    }

    const duplicates = withFlag("duplicate");
    expect(duplicates).toHaveLength(1);
    const [duplicate] = duplicates;
    const original = expected.find(
      (e) =>
        e !== duplicate &&
        e.fields.supplierVatNumber === duplicate?.fields.supplierVatNumber &&
        normalizeKey(e.fields.invoiceNumber ?? "") ===
          normalizeKey(duplicate?.fields.invoiceNumber ?? ""),
    );
    expect(original?.file.localeCompare(duplicate?.file ?? "")).toBe(-1);
    expect(original?.fields.invoiceNumber).not.toBe(duplicate?.fields.invoiceNumber);

    for (const flag of [
      "missing_vat_number",
      "invalid_vat_format",
      "totals_mismatch",
      "unknown_supplier",
      "wrong_buyer",
    ]) {
      expect(withFlag(flag).length, flag).toBeGreaterThan(0);
    }
    for (const set of sets) {
      expect(
        expected.some((e) => e.set === set && e.expectedFlags.length === 0),
        set,
      ).toBe(true);
    }
  });

  it("mixes languages, layouts and supplier countries in both sets", () => {
    for (const set of sets) {
      const specs = invoiceSpecs.filter((s) => s.set === set);
      expect(new Set(specs.map((s) => s.language)), set).toEqual(new Set(["lt", "en"]));
      expect(
        specs.some((s) => s.template === "odd"),
        set,
      ).toBe(true);
    }
    const countries = suppliers.map((s) => s.country);
    expect(countries.filter((c) => c === "LT").length).toBeGreaterThan(countries.length / 2);
    expect(countries.some((c) => c === "LV" || c === "PL")).toBe(true);
  });
});
