import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { describe, expect, it, vi } from "vitest";
import {
  createClaudeExtractor,
  createClaudeExtractorFromEnv,
  type MessagesClient,
} from "./claude.ts";
import { PROMPT_VERSION, SYSTEM_PROMPT, USER_INSTRUCTION } from "./prompt.ts";
import { ExtractionResultSchema } from "./extractor.ts";
import { RawExtractionSchema } from "./schema.ts";

const PDF = new TextEncoder().encode("%PDF-1.7 fake invoice bytes");
const NOW = new Date("2026-12-01T10:00:00.000Z");
const MODEL = "claude-test-model";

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

/** A Claude reply with the given text and stop reason. */
function reply(text: string, stopReason: Anthropic.StopReason = "end_turn"): Anthropic.Message {
  return {
    id: "msg_test",
    type: "message",
    role: "assistant",
    model: MODEL,
    content: [{ type: "text", text, citations: null }],
    stop_reason: stopReason,
    stop_sequence: null,
    stop_details: null,
    usage: { input_tokens: 1, output_tokens: 1 },
  } as Anthropic.Message;
}

/** A stubbed SDK client whose `messages.create` returns the given replies in turn. */
function stubClient(...replies: (Anthropic.Message | Error)[]) {
  const create = vi.fn(async () => {
    const next = replies.shift();
    if (!next) throw new Error("unexpected extra request");
    if (next instanceof Error) throw next;
    return next;
  });
  const client: MessagesClient = { messages: { create } };
  return { client, create };
}

function extractor(client: MessagesClient) {
  return createClaudeExtractor({ client, model: MODEL, now: () => NOW });
}

const metadata = {
  model: MODEL,
  promptVersion: PROMPT_VERSION,
  timestamp: "2026-12-01T10:00:00.000Z",
};

describe("Claude extractor", () => {
  it("returns normalized fields, the raw output and metadata for valid output", async () => {
    const { client, create } = stubClient(reply(validOutput));

    const result = await extractor(client).extract(PDF);

    expect(result).toEqual({
      ok: true,
      fields: {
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
            unitPrice: 3345,
            net: 10035,
            vatRate: 21,
            vatAmount: 2107,
          },
        ],
        netTotal: 10035,
        vatTotal: 2107,
        grossTotal: 12142,
      },
      rawOutput: validOutput,
      metadata,
    });
    expect(ExtractionResultSchema.safeParse(result).success).toBe(true);
    expect(create).toHaveBeenCalledTimes(1);
  });

  it("sends only the prompt and the PDF to the API", async () => {
    const { client, create } = stubClient(reply(validOutput));

    await extractor(client).extract(PDF);

    expect(create.mock.calls[0]).toStrictEqual([
      {
        model: MODEL,
        max_tokens: 16000,
        system: SYSTEM_PROMPT,
        messages: [
          {
            role: "user",
            content: [
              {
                type: "document",
                source: {
                  type: "base64",
                  media_type: "application/pdf",
                  data: Buffer.from(PDF).toString("base64"),
                },
              },
              { type: "text", text: USER_INSTRUCTION },
            ],
          },
        ],
        output_config: {
          format: {
            type: "json_schema",
            schema: zodOutputFormat(RawExtractionSchema).schema,
          },
        },
      },
    ]);
  });

  it("retries once when the first output is invalid", async () => {
    const { client, create } = stubClient(reply("not json"), reply(validOutput));

    const result = await extractor(client).extract(PDF);

    expect(result.ok).toBe(true);
    expect(result.rawOutput).toBe(validOutput);
    expect(create).toHaveBeenCalledTimes(2);
    // The retry sends the same request: nothing about the failure leaks in.
    expect(create.mock.calls[1]).toStrictEqual(create.mock.calls[0]);
  });

  it("returns a hard extraction_invalid flag when the output is invalid twice", async () => {
    const wrongTypes = JSON.stringify({
      ...JSON.parse(validOutput),
      grossTotal: "121,42",
    });
    const { client, create } = stubClient(reply("not json"), reply(wrongTypes));

    const result = await extractor(client).extract(PDF);

    expect(result).toEqual({
      ok: false,
      flag: {
        code: "extraction_invalid",
        severity: "hard",
        reason: expect.stringContaining("grossTotal"),
      },
      rawOutput: wrongTypes,
      metadata,
    });
    expect(create).toHaveBeenCalledTimes(2);
  });

  it("treats output cut off at the token limit as invalid", async () => {
    const { client } = stubClient(
      reply(validOutput.slice(0, 40), "max_tokens"),
      reply(validOutput.slice(0, 40), "max_tokens"),
    );

    const result = await extractor(client).extract(PDF);

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.flag.code).toBe("extraction_invalid");
    expect(result.flag.reason).toMatch(/token limit/);
  });

  it("returns a hard extraction_failed flag on an API error, without retrying", async () => {
    const { client, create } = stubClient(
      new Anthropic.APIConnectionError({ message: "Connection error." }),
    );

    const result = await extractor(client).extract(PDF);

    expect(result).toEqual({
      ok: false,
      flag: {
        code: "extraction_failed",
        severity: "hard",
        reason: expect.stringContaining("Connection error."),
      },
      rawOutput: null,
      metadata,
    });
    expect(create).toHaveBeenCalledTimes(1);
  });

  it("returns extraction_failed when an API error follows invalid output", async () => {
    const { client } = stubClient(
      reply("not json"),
      new Anthropic.InternalServerError(529, { type: "error" }, "Overloaded", new Headers()),
    );

    const result = await extractor(client).extract(PDF);

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.flag.code).toBe("extraction_failed");
    expect(result.flag.reason).toMatch(/529/);
    expect(result.rawOutput).toBe("not json");
  });

  it("returns extraction_failed when the model declines", async () => {
    const { client, create } = stubClient(reply("", "refusal"));

    const result = await extractor(client).extract(PDF);

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.flag.code).toBe("extraction_failed");
    expect(create).toHaveBeenCalledTimes(1);
  });
});

describe("createClaudeExtractorFromEnv", () => {
  it("needs an API key", () => {
    expect(() => createClaudeExtractorFromEnv({})).toThrow(/ANTHROPIC_API_KEY/);
  });

  it("defaults the model to Claude Sonnet 5.5 and reads CLAUDE_MODEL", () => {
    expect(createClaudeExtractorFromEnv({ ANTHROPIC_API_KEY: "test" }).model).toBe(
      "claude-sonnet-5-5",
    );
    expect(
      createClaudeExtractorFromEnv({
        ANTHROPIC_API_KEY: "test",
        CLAUDE_MODEL: "claude-haiku-5-5",
      }).model,
    ).toBe("claude-haiku-5-5");
  });
});
