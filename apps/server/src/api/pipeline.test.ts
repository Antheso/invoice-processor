import { afterEach, describe, expect, it } from "vitest";
import { makeInbox, seededStore, testApp } from "../test-helpers.ts";

describe("POST /api/pipeline/run", () => {
  let inbox: ReturnType<typeof makeInbox> | undefined;
  afterEach(() => inbox?.remove());

  it("processes the inbox and returns the summary; a second run skips the files", async () => {
    inbox = makeInbox(["INV-1", "INV-2"]);
    const app = testApp(seededStore(), { inboxDir: inbox.dir });

    const first = await app.inject({ method: "POST", url: "/api/pipeline/run" });

    expect(first.statusCode).toBe(200);
    expect(first.json()).toEqual({
      processed: [
        { fileName: "INV-1.pdf", invoiceId: expect.any(String), status: "ready", flags: [] },
        { fileName: "INV-2.pdf", invoiceId: expect.any(String), status: "ready", flags: [] },
      ],
      skipped: [],
    });
    const list = await app.inject({ method: "GET", url: "/api/invoices" });
    expect(list.json().invoices).toHaveLength(2);

    const second = await app.inject({ method: "POST", url: "/api/pipeline/run" });
    expect(second.json()).toEqual({
      processed: [],
      skipped: [
        { fileName: "INV-1.pdf", reason: "already_processed" },
        { fileName: "INV-2.pdf", reason: "already_processed" },
      ],
    });
  });

  it("returns a clear 503 when extraction isn't configured, and the server keeps serving", async () => {
    inbox = makeInbox(["INV-1"]);
    const app = testApp(seededStore(), {
      inboxDir: inbox.dir,
      createExtractor: () => {
        throw new Error("ANTHROPIC_API_KEY is not set.");
      },
    });

    const response = await app.inject({ method: "POST", url: "/api/pipeline/run" });

    expect(response.statusCode).toBe(503);
    expect(response.json()).toEqual({
      error: "Extraction is not configured: ANTHROPIC_API_KEY is not set.",
    });
    const health = await app.inject({ method: "GET", url: "/api/health" });
    expect(health.statusCode).toBe(200);
  });

  it("returns 503 when the inbox folder is missing", async () => {
    const app = testApp(seededStore(), { inboxDir: "/nonexistent-inbox" });

    const response = await app.inject({ method: "POST", url: "/api/pipeline/run" });

    expect(response.statusCode).toBe(503);
    expect(response.json().error).toMatch(/pnpm run reset/);
  });

  it("refuses a second run for the company while one is in progress", async () => {
    inbox = makeInbox(["INV-1"]);
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    const app = testApp(seededStore(), {
      inboxDir: inbox.dir,
      createExtractor: () => ({
        async extract() {
          await gate;
          return {
            ok: false,
            flag: { code: "extraction_failed", severity: "hard", reason: "stub" },
            rawOutput: null,
            metadata: {
              model: "stub",
              promptVersion: "test",
              timestamp: "2026-01-20T10:00:00.000Z",
            },
          };
        },
      }),
    });

    const first = app.inject({ method: "POST", url: "/api/pipeline/run" });
    await new Promise((resolve) => setTimeout(resolve, 10));
    const second = await app.inject({ method: "POST", url: "/api/pipeline/run" });
    release();

    expect(second.statusCode).toBe(409);
    expect((await first).statusCode).toBe(200);
  });
});
