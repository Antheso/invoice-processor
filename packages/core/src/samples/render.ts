import path from "node:path";
import PDFDocument from "pdfkit";
import type { BuiltInvoice } from "./build.ts";
import type { Language, Party } from "./data.ts";
import { formatDate, formatMoney, formatQuantity, labels, type Labels } from "./labels.ts";

type Doc = PDFKit.PDFDocument;

const fontDir = path.join(import.meta.dirname, "../../assets/fonts");
const REGULAR = "NotoSans";
const BOLD = "NotoSans-Bold";

const PAGE_WIDTH = 595.28; // A4
const MARGIN = 50;
const CONTENT_WIDTH = PAGE_WIDTH - 2 * MARGIN;
const INK = "#1f2933";
const MUTED = "#616e7c";

/**
 * Renders one invoice to PDF bytes. The output carries no document metadata
 * and is byte-for-byte reproducible.
 */
export function renderInvoice(invoice: BuiltInvoice): Promise<Buffer> {
  const doc = new PDFDocument({
    size: "A4",
    margin: MARGIN,
    // pdfkit derives the file ID from the info dictionary, so a fixed date
    // and a per-file key make the ID reproducible. Both are removed below.
    info: { CreationDate: new Date(Date.UTC(2026, 0, 1)), Keywords: invoice.spec.file },
  });
  for (const key of Object.keys(doc.info)) delete doc.info[key as keyof typeof doc.info];
  // pdfkit would otherwise write an XMP stream (creation date, producer) on end.
  (doc as unknown as { endMetadata: () => void }).endMetadata = () => {};

  doc.registerFont(REGULAR, path.join(fontDir, "NotoSans-Regular.ttf"));
  doc.registerFont(BOLD, path.join(fontDir, "NotoSans-Bold.ttf"));
  doc.font(REGULAR).fillColor(INK);

  const chunks: Buffer[] = [];
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on("data", (chunk: Buffer) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
  });

  const view = makeView(invoice);
  templates[invoice.spec.template](doc, view);
  doc.end();
  return done;
}

/** The printed strings of an invoice, in its language. */
type View = ReturnType<typeof makeView>;

function makeView(invoice: BuiltInvoice) {
  const { spec, fields } = invoice;
  const language: Language = spec.language;
  const l = labels[language];
  const money = (cents: number | null) => (cents === null ? "" : formatMoney(cents, language));
  const supplier: Party = {
    ...spec.supplier,
    vatNumber: fields.supplierVatNumber ?? "",
  };
  return {
    l,
    language,
    money,
    date: (iso: string | null, style: "short" | "long" = "short") =>
      iso === null ? "" : formatDate(iso, language, style),
    fields,
    supplier,
    iban: spec.supplier.iban,
    buyer: spec.buyer,
    reverseCharge: fields.lineItems.every((line) => line.vatRate === 0),
    lines: fields.lineItems.map((line, i) => ({
      number: String(i + 1),
      description: line.description,
      quantity: formatQuantity(line.quantity, language),
      unit: l.units[invoice.units[i] ?? "pcs"],
      unitPrice: money(line.unitPrice),
      net: money(line.net),
      vatRate: `${line.vatRate} %`,
      vatAmount: money(line.vatAmount),
    })),
  };
}

const templates: Record<BuiltInvoice["spec"]["template"], (doc: Doc, view: View) => void> = {
  classic: renderClassic,
  banded: renderBanded,
  odd: renderOdd,
};

// ---------------------------------------------------------------- helpers

function partyLines(party: Party, l: Labels): string[] {
  const lines = [party.address];
  if (party.companyCode) lines.push(`${l.companyCode}: ${party.companyCode}`);
  if (party.vatNumber) lines.push(`${l.vatNumber}: ${party.vatNumber}`);
  return lines;
}

/** Draws a labelled party block and returns the y below it. */
function partyBlock(
  doc: Doc,
  heading: string,
  party: Party,
  l: Labels,
  x: number,
  y: number,
  width: number,
  color = INK,
): number {
  doc
    .font(BOLD)
    .fontSize(8)
    .fillColor(color === INK ? MUTED : color);
  doc.text(heading.toUpperCase(), x, y, { width, characterSpacing: 0.5 });
  doc
    .font(BOLD)
    .fontSize(11)
    .fillColor(color)
    .text(party.name, x, doc.y + 2, { width });
  doc.font(REGULAR).fontSize(9);
  for (const line of partyLines(party, l)) doc.text(line, x, doc.y + 1, { width });
  doc.fillColor(INK);
  return doc.y;
}

/** Draws label/value rows with right-aligned values; returns the y below. */
function keyValues(
  doc: Doc,
  rows: [string, string][],
  x: number,
  y: number,
  width: number,
  options: { size?: number; boldLast?: boolean; labelWidth?: number } = {},
): number {
  const size = options.size ?? 9;
  const labelWidth = options.labelWidth ?? width * 0.55;
  let cursor = y;
  rows.forEach(([label, value], i) => {
    const bold = options.boldLast && i === rows.length - 1;
    doc.font(bold ? BOLD : REGULAR).fontSize(bold ? size + 2 : size);
    doc.fillColor(bold ? INK : MUTED).text(label, x, cursor, { width: labelWidth });
    doc
      .fillColor(INK)
      .text(value, x + labelWidth, cursor, { width: width - labelWidth, align: "right" });
    cursor = doc.y + 3;
  });
  return cursor;
}

type Column = {
  key: keyof View["lines"][number];
  header: string;
  width: number;
  align: "left" | "right";
};

function columns(l: Labels): Column[] {
  return [
    { key: "number", header: l.number, width: 28, align: "left" },
    { key: "description", header: l.description, width: 157, align: "left" },
    { key: "quantity", header: l.quantity, width: 40, align: "right" },
    { key: "unit", header: l.unit, width: 42, align: "left" },
    { key: "unitPrice", header: l.unitPrice, width: 54, align: "right" },
    { key: "net", header: l.net, width: 64, align: "right" },
    { key: "vatRate", header: l.vatRate, width: 40, align: "right" },
    { key: "vatAmount", header: l.vatAmount, width: 70, align: "right" },
  ];
}

/** Draws the line-item table and returns the y below it. */
function lineTable(
  doc: Doc,
  view: View,
  y: number,
  style: { headerFill?: string; headerInk?: string; zebra?: string; rules?: boolean },
): number {
  const cols = columns(view.l);
  const pad = 4;
  const rowHeight = (cells: string[], font: string) => {
    doc.font(font).fontSize(8.5);
    return (
      Math.max(
        ...cells.map((text, i) =>
          doc.heightOfString(text, { width: (cols[i]?.width ?? 0) - 2 * pad }),
        ),
      ) +
      2 * pad
    );
  };
  const drawRow = (cells: string[], top: number, font: string, ink: string, fill?: string) => {
    const height = rowHeight(cells, font);
    if (fill) doc.rect(MARGIN, top, CONTENT_WIDTH, height).fill(fill);
    let x = MARGIN;
    doc.font(font).fontSize(8.5).fillColor(ink);
    cells.forEach((text, i) => {
      const col = cols[i];
      if (!col) return;
      doc.text(text, x + pad, top + pad, { width: col.width - 2 * pad, align: col.align });
      x += col.width;
    });
    if (style.rules) {
      doc
        .moveTo(MARGIN, top + height)
        .lineTo(MARGIN + CONTENT_WIDTH, top + height)
        .lineWidth(0.5)
        .strokeColor("#cbd2d9")
        .stroke();
    }
    doc.fillColor(INK);
    return top + height;
  };

  let cursor = drawRow(
    cols.map((c) => c.header),
    y,
    BOLD,
    style.headerInk ?? INK,
    style.headerFill,
  );
  view.lines.forEach((line, i) => {
    const fill = style.zebra && i % 2 === 1 ? style.zebra : undefined;
    cursor = drawRow(
      cols.map((c) => line[c.key]),
      cursor,
      REGULAR,
      INK,
      fill,
    );
  });
  return cursor;
}

function totalsRows(view: View): [string, string][] {
  const { l, fields, money } = view;
  return [
    [l.netTotal, money(fields.netTotal)],
    [l.vatTotal, money(fields.vatTotal)],
    [`${l.grossTotal} (${fields.currency})`, money(fields.grossTotal)],
  ];
}

function footerNotes(doc: Doc, view: View, y: number): void {
  const { l } = view;
  doc.font(REGULAR).fontSize(8.5).fillColor(MUTED);
  if (view.reverseCharge) doc.text(l.reverseCharge, MARGIN, y, { width: CONTENT_WIDTH });
  doc.text(`${l.bankAccount}: ${view.iban}`, MARGIN, view.reverseCharge ? doc.y + 2 : y, {
    width: CONTENT_WIDTH,
  });
  doc.text(l.thanks, MARGIN, doc.y + 2, { width: CONTENT_WIDTH });
  doc.fillColor(INK);
}

// -------------------------------------------------------------- templates

/** Title and meta on top, supplier and buyer side by side, table, totals. */
function renderClassic(doc: Doc, view: View): void {
  const { l, fields } = view;
  doc.font(BOLD).fontSize(20).text(l.title, MARGIN, MARGIN, { width: 260 });
  keyValues(
    doc,
    [
      [l.invoiceNumber, fields.invoiceNumber ?? ""],
      [l.issueDate, view.date(fields.issueDate)],
      [l.dueDate, view.date(fields.dueDate)],
    ],
    335,
    MARGIN + 4,
    210,
  );

  const top = 140;
  const left = partyBlock(doc, l.supplier, view.supplier, l, MARGIN, top, 230);
  const right = partyBlock(doc, l.buyer, view.buyer, l, 315, top, 230);

  const tableEnd = lineTable(doc, view, Math.max(left, right) + 28, { rules: true });
  const totalsEnd = keyValues(doc, totalsRows(view), 335, tableEnd + 14, 210, { boldLast: true });
  footerNotes(doc, view, totalsEnd + 30);
}

/** A coloured band with the supplier, the buyer and a meta box, a striped table. */
function renderBanded(doc: Doc, view: View): void {
  const { l, fields } = view;
  const band = "#0b4f6c";
  doc.rect(0, 0, PAGE_WIDTH, 125).fill(band);
  doc
    .font(BOLD)
    .fontSize(18)
    .fillColor("#ffffff")
    .text(view.supplier.name, MARGIN, 34, { width: 300 });
  doc.font(REGULAR).fontSize(9);
  for (const line of partyLines(view.supplier, l))
    doc.text(line, MARGIN, doc.y + 1, { width: 300 });
  doc.font(BOLD).fontSize(15).text(l.title, 345, 36, { width: 200, align: "right" });
  doc
    .font(REGULAR)
    .fontSize(10)
    .text(fields.invoiceNumber ?? "", 345, doc.y + 2, { width: 200, align: "right" });
  doc.fillColor(INK);

  const top = 150;
  const buyerEnd = partyBlock(doc, l.buyer, view.buyer, l, MARGIN, top, 250);
  doc
    .rect(335, top - 6, 210, 62)
    .lineWidth(0.8)
    .strokeColor(band)
    .stroke();
  keyValues(
    doc,
    [
      [l.invoiceNumber, fields.invoiceNumber ?? ""],
      [l.issueDate, view.date(fields.issueDate)],
      [l.dueDate, view.date(fields.dueDate)],
    ],
    343,
    top,
    194,
  );

  const tableEnd = lineTable(doc, view, Math.max(buyerEnd, top + 62) + 24, {
    headerFill: band,
    headerInk: "#ffffff",
    zebra: "#eef4f7",
  });
  const boxTop = tableEnd + 14;
  doc.rect(325, boxTop, 220, 62).fill("#eef4f7");
  doc.fillColor(INK);
  const totalsEnd = keyValues(doc, totalsRows(view), 333, boxTop + 7, 204, { boldLast: true });
  footerNotes(doc, view, Math.max(totalsEnd, boxTop + 62) + 30);
}

/**
 * The odd layout: totals first, the buyer before the supplier, line items as
 * a numbered list, and the invoice number and dates at the very bottom.
 */
function renderOdd(doc: Doc, view: View): void {
  const { l, fields, money } = view;
  const currency = fields.currency ?? "";

  // Totals box, top left.
  doc.rect(MARGIN, MARGIN, 230, 68).lineWidth(1.2).strokeColor(INK).stroke();
  keyValues(doc, totalsRows(view), MARGIN + 10, MARGIN + 10, 210, { boldLast: true });

  // Buyer, top right.
  partyBlock(doc, l.buyer, view.buyer, l, 315, MARGIN, 230);

  // Title, small and centred, below.
  doc.font(BOLD).fontSize(13).fillColor(MUTED).text(l.title.toUpperCase(), MARGIN, 165, {
    width: CONTENT_WIDTH,
    align: "center",
    characterSpacing: 2,
  });
  doc.fillColor(INK);

  // Line items as a numbered list.
  let y = 200;
  view.fields.lineItems.forEach((item, i) => {
    const line = view.lines[i];
    if (!line) return;
    doc
      .font(BOLD)
      .fontSize(10)
      .text(`${line.number}. ${line.description}`, MARGIN, y, { width: CONTENT_WIDTH });
    doc.font(REGULAR).fontSize(9).fillColor(MUTED);
    doc.text(
      `${line.quantity} ${line.unit} × ${line.unitPrice} ${currency} = ${line.net} ${currency}` +
        ` · ${l.vatAmount} ${item.vatRate} %: ${money(item.vatAmount)} ${currency}`,
      MARGIN + 14,
      doc.y + 1,
      { width: CONTENT_WIDTH - 14 },
    );
    doc.fillColor(INK);
    y = doc.y + 10;
  });

  footerNotes(doc, view, y + 10);

  // Supplier bottom left, meta bottom right.
  const bottom = 640;
  doc
    .moveTo(MARGIN, bottom - 14)
    .lineTo(MARGIN + CONTENT_WIDTH, bottom - 14)
    .lineWidth(0.5)
    .strokeColor(MUTED)
    .stroke();
  partyBlock(doc, l.supplier, view.supplier, l, MARGIN, bottom, 250);
  keyValues(
    doc,
    [
      [l.invoiceNumber, fields.invoiceNumber ?? ""],
      [l.issueDate, view.date(fields.issueDate, "long")],
      [l.dueDate, view.date(fields.dueDate, "long")],
    ],
    315,
    bottom,
    230,
    { labelWidth: 90 },
  );
}
