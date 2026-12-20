import { beforeAll, describe, expect, it, vi } from "vitest";
import { ExtractionResultSchema } from "./extractor.ts";
import { createOllamaExtractor } from "./ollama.ts";
import { PROMPT_VERSION, SYSTEM_PROMPT, USER_INSTRUCTION } from "./prompt.ts";
import { makeTestPdf } from "./test-pdf.ts";

const BASE_URL = "http://ollama.test:11434";
const MODEL = "vision-test:8b";
const NOW = new Date("2026-12-01T10:00:00.000Z");

const validOutput = JSON.stringify({
  supplierName: "UAB Example Supplier",
  supplierVatNumber: "LT123456789",
  buyerName: "Example Buyer Ltd",
  buyerVatNumber: "LT987654321",
  invoiceNumber: "EX-1",
  issueDate: "2026-11-02",
  dueDate: "2026-12-02",
  currency: "EUR",
  lineItems: [
    {
      description: "Consulting",
      quantity: 3,
      unitPrice: 33.45,
      net: 100.35,
      vatRate: 21,
      vatAmount: 21.07,
    },
  ],
  netTotal: 100.35,
  vatTotal: 21.07,
  grossTotal: 121.42,
});

/** An Ollama `/api/chat` reply with the given content. */
function chatReply(content: string, doneReason = "stop"): Response {
  return Response.json({
    model: MODEL,
    message: { role: "assistant", content },
    done: true,
    done_reason: doneReason,
  });
}

/** A stubbed `fetch` that answers with the given responses in turn. */
function stubFetch(...responses: (Response | Error)[]) {
  return vi.fn<typeof fetch>(async () => {
    const next = responses.shift();
    if (!next) throw new Error("unexpected extra request");
    if (next instanceof Error) throw next;
    return next;
  });
}

function extractor(fetchImpl: typeof fetch) {
  return createOllamaExtractor({ baseUrl: BASE_URL, model: MODEL, fetchImpl, now: () => NOW });
}

let pdf: Uint8Array;
beforeAll(async () => {
  pdf = await makeTestPdf(2);
});

describe("Ollama extractor", () => {
  it("sends the prompt and one image per page, and nothing else", async () => {
    const fetchImpl = stubFetch(chatReply(validOutput));

    await extractor(fetchImpl).extract(pdf);

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(String(url)).toBe(`${BASE_URL}/api/chat`);
    expect(init?.method).toBe("POST");
    const body = JSON.parse(String(init?.body));
    expect(Object.keys(body).sort()).toEqual([
      "format",
      "messages",
      "model",
      "options",
      "stream",
      "think",
    ]);
    expect(body.model).toBe(MODEL);
    expect(body.stream).toBe(false);
    // Ollama's default 4096-token context is too small for page images.
    expect(body.options).toEqual({ temperature: 0, num_ctx: 16384, num_predict: 8192 });
    expect(body.think).toBe(false);
    expect(body.format).toMatchObject({ type: "object", required: expect.any(Array) });
    expect(body.format.properties).toHaveProperty("lineItems");
    expect(body.messages).toEqual([
      { role: "system", content: SYSTEM_PROMPT },
      { role: "user", content: USER_INSTRUCTION, images: [expect.any(String), expect.any(String)] },
    ]);
    // Each image is a base64 PNG.
    for (const image of body.messages[1].images) {
      expect(Buffer.from(image, "base64").subarray(1, 4).toString("latin1")).toBe("PNG");
    }
  });

  it("keeps a path in the base URL, as behind a reverse proxy", async () => {
    const fetchImpl = stubFetch(chatReply(validOutput));
    const proxied = createOllamaExtractor({
      baseUrl: "https://gpu.example.test/ollama",
      model: MODEL,
      fetchImpl,
    });

    await proxied.extract(pdf);

    expect(String(fetchImpl.mock.calls[0]![0])).toBe("https://gpu.example.test/ollama/api/chat");
  });

  it("returns normalized fields, the raw output and metadata for valid output", async () => {
    const result = await extractor(stubFetch(chatReply(validOutput))).extract(pdf);

    expect(ExtractionResultSchema.parse(result)).toEqual(result);
    expect(result).toMatchObject({
      ok: true,
      rawOutput: validOutput,
      metadata: {
        model: `ollama/${MODEL}`,
        promptVersion: PROMPT_VERSION,
        timestamp: NOW.toISOString(),
      },
    });
    if (!result.ok) throw new Error("expected success");
    expect(result.fields.grossTotal).toBe(12142);
    expect(result.fields.lineItems[0]?.unitPrice).toBe(3345);
  });

  it("asks once more when the output is invalid", async () => {
    const fetchImpl = stubFetch(chatReply("not json"), chatReply(validOutput));

    const result = await extractor(fetchImpl).extract(pdf);

    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(result.ok).toBe(true);
  });

  it("flags extraction_invalid when the output is invalid twice", async () => {
    const wrongShape = JSON.stringify({ supplierName: "Only a name" });
    const fetchImpl = stubFetch(chatReply("not json"), chatReply(wrongShape));

    const result = await extractor(fetchImpl).extract(pdf);

    expect(result).toMatchObject({
      ok: false,
      flag: { code: "extraction_invalid", severity: "hard" },
      rawOutput: wrongShape,
    });
  });

  it("treats output cut off at the token limit as invalid", async () => {
    const cutOff = validOutput.slice(0, 40);
    const fetchImpl = stubFetch(chatReply(cutOff, "length"), chatReply(cutOff, "length"));

    const result = await extractor(fetchImpl).extract(pdf);

    expect(result).toMatchObject({
      ok: false,
      flag: { code: "extraction_invalid", reason: expect.stringContaining("cut off") },
    });
  });

  it("flags extraction_failed with Ollama's message when it answers with an error", async () => {
    const notFound = Response.json({ error: `model "${MODEL}" not found` }, { status: 404 });

    const result = await extractor(stubFetch(notFound)).extract(pdf);

    expect(result).toMatchObject({
      ok: false,
      flag: {
        code: "extraction_failed",
        severity: "hard",
        reason: `Ollama error (HTTP 404): model "${MODEL}" not found`,
      },
      rawOutput: null,
    });
  });

  it("flags extraction_failed when Ollama can't be reached", async () => {
    const refused = new TypeError("fetch failed", {
      cause: Object.assign(new Error("connect ECONNREFUSED"), { code: "ECONNREFUSED" }),
    });

    const result = await extractor(stubFetch(refused)).extract(pdf);

    expect(result).toMatchObject({
      ok: false,
      flag: {
        code: "extraction_failed",
        reason: expect.stringContaining(`Could not reach Ollama at ${BASE_URL}`),
      },
    });
  });

  it("leaves a user and password in the base URL out of the flag reason", async () => {
    // Node's fetch refuses a URL with credentials; the reason is saved and shown.
    const refused = new TypeError(
      "Request cannot be constructed from a URL that includes credentials",
    );
    const withCredentials = createOllamaExtractor({
      baseUrl: "https://admin:s3cret@gpu.example.test/ollama",
      model: MODEL,
      fetchImpl: stubFetch(refused),
    });

    const result = await withCredentials.extract(pdf);

    expect(result).toMatchObject({
      ok: false,
      flag: {
        code: "extraction_failed",
        reason: expect.stringContaining(
          "Could not reach Ollama at https://gpu.example.test/ollama:",
        ),
      },
    });
    expect(JSON.stringify(result)).not.toMatch(/admin|s3cret/);
  });

  it("flags extraction_failed when the request times out", async () => {
    const timeout = new DOMException("The operation was aborted due to timeout", "TimeoutError");

    const result = await extractor(stubFetch(timeout)).extract(pdf);

    expect(result).toMatchObject({
      ok: false,
      flag: {
        code: "extraction_failed",
        severity: "hard",
        reason: `Could not reach Ollama at ${BASE_URL}: timed out.`,
      },
      rawOutput: null,
    });
  });

  it("flags extraction_failed without calling Ollama when the PDF can't be read", async () => {
    const fetchImpl = stubFetch();

    const result = await extractor(fetchImpl).extract(new TextEncoder().encode("not a pdf"));

    expect(fetchImpl).not.toHaveBeenCalled();
    expect(result).toMatchObject({
      ok: false,
      flag: { code: "extraction_failed", reason: expect.stringContaining("could not be read") },
    });
  });
});
