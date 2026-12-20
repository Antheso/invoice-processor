/**
 * A small typed client for the server's `/api` and the mock ERP's
 * `/mock-erp`. Responses are checked
 * against the shared Zod schemas from core; errors carry the server's message.
 */
import {
  ApiErrorBodySchema,
  InvoiceListResponseSchema,
  LedgerListResponseSchema,
  PipelineSummarySchema,
  type InvoiceListItem,
  type LedgerEntry,
  type InvoiceStatus,
  type PipelineSummary,
} from "@invoice-processor/core";
import type { z } from "zod";

export class ApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

/** Fetches `url` (e.g. `/api/invoices`) and checks the JSON response against `schema`. */
async function request<T>(url: string, schema: z.ZodType<T>, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...init,
    headers: { Accept: "application/json", ...init?.headers },
  });
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const error = ApiErrorBodySchema.safeParse(body);
    throw new ApiError(
      error.success ? error.data.error : `Request failed (${response.status})`,
      response.status,
    );
  }
  return schema.parse(body);
}

export async function fetchInvoices(
  status?: InvoiceStatus,
  signal?: AbortSignal,
): Promise<InvoiceListItem[]> {
  const query = status ? `?${new URLSearchParams({ status })}` : "";
  const { invoices } = await request(`/api/invoices${query}`, InvoiceListResponseSchema, {
    signal,
  });
  return invoices;
}

export function runPipeline(): Promise<PipelineSummary> {
  return request("/api/pipeline/run", PipelineSummarySchema, { method: "POST" });
}

/** What the mock ERP received: the company's ledger entries. */
export async function fetchLedger(signal?: AbortSignal): Promise<LedgerEntry[]> {
  const { entries } = await request("/mock-erp/entries", LedgerListResponseSchema, { signal });
  return entries;
}

/** A message for people from anything a request threw. */
export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
