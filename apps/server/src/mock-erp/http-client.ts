import {
  ApiErrorBodySchema,
  LedgerEntrySchema,
  type AccountingClient,
  type PostingResult,
} from "@invoice-processor/core";
import { z } from "zod";
import { COMPANY_HEADER } from "../api/company-scope.ts";

const CreatedSchema = z.object({ entry: LedgerEntrySchema });

/** How long to wait for the ERP before treating it as unreachable. */
const TIMEOUT_MS = 10_000;

/** The message of a failed `fetch`: Node puts the reason (e.g. ECONNREFUSED) in `cause`. */
export function networkMessage(error: unknown): string {
  if (error instanceof Error && error.name === "TimeoutError") return "timed out";
  const cause = error instanceof Error ? error.cause : undefined;
  if (cause instanceof Error && cause.message) return cause.message;
  return error instanceof Error ? error.message : String(error);
}

/**
 * An `AccountingClient` that posts to the mock ERP's routes over HTTP, at
 * `baseUrl` (e.g. `http://127.0.0.1:3000/mock-erp`). `fetchImpl` is for
 * tests. Every outcome, network errors included, is a `PostingResult`.
 */
export function createHttpAccountingClient(
  baseUrl: string,
  fetchImpl: typeof fetch = fetch,
): AccountingClient {
  const url = `${baseUrl.replace(/\/+$/, "")}/entries`;
  return {
    async postEntry(companyId, entry): Promise<PostingResult> {
      let response: Response;
      try {
        response = await fetchImpl(url, {
          method: "POST",
          headers: { "Content-Type": "application/json", [COMPANY_HEADER]: companyId },
          body: JSON.stringify(entry),
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
      } catch (error) {
        return { ok: false, error: "unreachable", message: `${url}: ${networkMessage(error)}` };
      }
      const body: unknown = await response.json().catch(() => null);
      if (response.ok) {
        const created = CreatedSchema.safeParse(body);
        return created.success
          ? { ok: true, entry: created.data.entry }
          : { ok: false, error: "rejected", message: "unexpected response from the ERP" };
      }
      const errorBody = ApiErrorBodySchema.safeParse(body);
      const detail = errorBody.success ? errorBody.data.error : response.statusText;
      return response.status === 409
        ? { ok: false, error: "duplicate", message: detail }
        : { ok: false, error: "rejected", message: `HTTP ${response.status}: ${detail}` };
    },
  };
}
