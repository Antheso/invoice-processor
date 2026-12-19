import { vi } from "vitest";

type Handler = (request: { method: string; url: URL }) => Response | Promise<Response>;

export const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

/**
 * Replaces `fetch` with `handler` and records the requests made. URLs are
 * resolved against a dummy origin so tests can read the path and query.
 */
export function mockFetch(handler: Handler) {
  const requests: Array<{ method: string; url: URL }> = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const request = {
        method: init?.method ?? "GET",
        url: new URL(String(input), "http://localhost"),
      };
      requests.push(request);
      return handler(request);
    }),
  );
  return requests;
}
