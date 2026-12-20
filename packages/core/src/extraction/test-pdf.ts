import PDFDocument from "pdfkit";

/** A small A4 PDF with the given number of pages, made in memory (tests only). */
export function makeTestPdf(pages: number): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: "A4", autoFirstPage: false });
    const chunks: Buffer[] = [];
    doc.on("data", (chunk: Buffer) => chunks.push(chunk));
    doc.on("end", () => resolve(new Uint8Array(Buffer.concat(chunks))));
    doc.on("error", reject);
    for (let i = 1; i <= pages; i++) doc.addPage().fontSize(24).text(`Page ${i}`);
    doc.end();
  });
}
