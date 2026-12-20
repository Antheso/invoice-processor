import { describe, expect, it } from "vitest";
import { renderPdfPages } from "./render-pages.ts";
import { makeTestPdf } from "./test-pdf.ts";

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** Width and height from a PNG's IHDR chunk. */
function pngSize(png: Uint8Array): { width: number; height: number } {
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  return { width: view.getUint32(16), height: view.getUint32(20) };
}

describe("renderPdfPages", () => {
  it("renders every page to a PNG", async () => {
    const images = await renderPdfPages(await makeTestPdf(2));

    expect(images).toHaveLength(2);
    for (const image of images) {
      expect([...image.subarray(0, 8)]).toEqual(PNG_SIGNATURE);
    }
  });

  it("renders at about 144 dpi, enough to read small print", async () => {
    const [image] = await renderPdfPages(await makeTestPdf(1));

    // A4 is 595 x 842 points; at scale 2 that is about 1190 x 1684 pixels.
    expect(pngSize(image!)).toEqual({ width: 1191, height: 1684 });
  });

  it("accepts a Node Buffer, as readFileSync returns", async () => {
    const images = await renderPdfPages(Buffer.from(await makeTestPdf(1)));

    expect(images).toHaveLength(1);
  });

  it("rejects bytes that are not a PDF", async () => {
    await expect(renderPdfPages(new TextEncoder().encode("not a pdf"))).rejects.toThrow();
  });
});
