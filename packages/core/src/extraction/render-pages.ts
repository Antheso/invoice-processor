import { createCanvas } from "@napi-rs/canvas";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import type { PDFPageProxy } from "pdfjs-dist";

/** 2x the PDF's 72 points per inch: about 144 dpi, enough for small print. */
const SCALE = 2;

/**
 * Renders every page of a PDF to a PNG, for models that read images rather
 * than PDFs. Throws if the bytes are not a readable PDF.
 */
export async function renderPdfPages(pdf: Uint8Array): Promise<Uint8Array[]> {
  // pdf.js takes ownership of the bytes and refuses a Node Buffer, so pass
  // a plain Uint8Array copy.
  const loading = getDocument({ data: new Uint8Array(pdf), verbosity: 0 });
  try {
    const document = await loading.promise;
    const images: Uint8Array[] = [];
    for (let number = 1; number <= document.numPages; number++) {
      const page = await document.getPage(number);
      const viewport = page.getViewport({ scale: SCALE });
      const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
      await page.render({
        // pdf.js types the canvas as a DOM element; in Node it draws on this one.
        canvas: canvas as unknown as Parameters<PDFPageProxy["render"]>[0]["canvas"],
        viewport,
        background: "white",
      }).promise;
      images.push(new Uint8Array(await canvas.encode("png")));
      page.cleanup();
    }
    return images;
  } finally {
    await loading.destroy();
  }
}
