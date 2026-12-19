import type { InvoiceFields, LineItem } from "../invoice.ts";
import type { ExpectedInvoice } from "./expected.ts";
import type { InvoiceSpec, Unit } from "./data.ts";
import type { Random } from "./random.ts";

/** Everything needed to render one invoice: the printed fields and their presentation. */
export type BuiltInvoice = {
  spec: InvoiceSpec;
  fields: InvoiceFields;
  units: Unit[];
};

const quantityRange: Record<Unit, [number, number]> = {
  pcs: [1, 6],
  h: [2, 48], // in half hours: 1 to 24 hours
  km: [80, 450],
  box: [1, 10],
};

function addDays(isoDate: string, days: number): string {
  const date = new Date(`${isoDate}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function buildLines(spec: InvoiceSpec, random: Random): { lines: LineItem[]; units: Unit[] } {
  if (spec.lineCount > spec.supplier.catalog.length) {
    throw new Error(`${spec.file}: lineCount exceeds the supplier's catalogue`);
  }
  const items = random.sample(spec.supplier.catalog, spec.lineCount);
  const lines = items.map((item): LineItem => {
    const [min, max] = item.quantity ?? quantityRange[item.unit];
    const quantity =
      item.unit === "h" && !item.quantity ? random.int(min, max) / 2 : random.int(min, max);
    // Vary the catalogue price by up to ±10 %, rounded to whole cents.
    const unitPrice = Math.max(1, Math.round(item.price * (0.9 + random.next() * 0.2)));
    const net = Math.round(quantity * unitPrice);
    const vatRate = item.vatRate ?? spec.supplier.vatRate;
    const vatAmount = Math.round((net * vatRate) / 100);
    return {
      description: spec.language === "lt" ? item.lt : item.en,
      quantity,
      unitPrice,
      net,
      vatRate,
      vatAmount,
    };
  });
  return { lines, units: items.map((item) => item.unit) };
}

const sum = (values: number[]): number => values.reduce((a, b) => a + b, 0);

/** Turns the invoice specs into printed fields, consuming `random` in spec order. */
export function buildInvoices(specs: readonly InvoiceSpec[], random: Random): BuiltInvoice[] {
  const built = new Map<string, BuiltInvoice>();
  for (const spec of specs) {
    const source = spec.linesFrom ? built.get(spec.linesFrom) : undefined;
    if (spec.linesFrom && !source) {
      throw new Error(`${spec.file}: linesFrom ${spec.linesFrom} must come earlier`);
    }
    const { lines, units } = source
      ? { lines: source.fields.lineItems.map((l) => ({ ...l })), units: [...source.units] }
      : buildLines(spec, random);

    if (spec.tamper?.kind === "lineVat") {
      const line = lines[spec.tamper.line];
      if (!line) throw new Error(`${spec.file}: no line ${spec.tamper.line}`);
      line.vatAmount += spec.tamper.deltaCents;
    }
    const netTotal = sum(lines.map((l) => l.net));
    const vatTotal = sum(lines.map((l) => l.vatAmount));
    let grossTotal = netTotal + vatTotal;
    if (spec.tamper?.kind === "grossTotal") grossTotal += spec.tamper.deltaCents;

    const fields: InvoiceFields = {
      supplierName: spec.supplier.name,
      supplierVatNumber:
        spec.printedSupplierVat === undefined ? spec.supplier.vatNumber : spec.printedSupplierVat,
      buyerName: spec.buyer.name,
      buyerVatNumber: spec.buyer.vatNumber,
      invoiceNumber: spec.invoiceNumber,
      issueDate: spec.issueDate,
      dueDate: addDays(spec.issueDate, spec.paymentDays),
      currency: "EUR",
      lineItems: lines,
      netTotal,
      vatTotal,
      grossTotal,
    };
    built.set(spec.file, { spec, fields, units });
  }
  return [...built.values()];
}

export function toExpected(invoice: BuiltInvoice): ExpectedInvoice {
  return {
    file: invoice.spec.file,
    set: invoice.spec.set,
    fields: invoice.fields,
    expectedFlags: invoice.spec.expectedFlags,
  };
}
