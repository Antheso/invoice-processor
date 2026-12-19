import { vi } from "vitest";

type RecordedRequest = { method: string; url: URL; body: unknown };
type Handler = (request: RecordedRequest) => Response | Promise<Response>;

export const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

/**
 * Replaces `fetch` with `handler` and records the requests made. URLs are
 * resolved against a dummy origin so tests can read the path and query; a
 * JSON body is parsed.
 */
export function mockFetch(handler: Handler) {
  const requests: RecordedRequest[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const request = {
        method: init?.method ?? "GET",
        url: new URL(String(input), "http://localhost"),
        body: typeof init?.body === "string" ? JSON.parse(init.body) : undefined,
      };
      requests.push(request);
      return handler(request);
    }),
  );
  return requests;
}
