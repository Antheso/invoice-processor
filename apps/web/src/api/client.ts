/**
 * A small typed client for the server's `/api` and the mock ERP's
 * `/mock-erp`. Responses are checked
 * against the shared Zod schemas from core; errors carry the server's message.
 */
import {
  ApiErrorBodySchema,
  InvoiceDetailSchema,
  InvoiceListResponseSchema,
  LedgerListResponseSchema,
  PipelineSummarySchema,
  type ApproveBody,
  type EditFieldsBody,
  type InvoiceDetail,
  type InvoiceListItem,
  type RejectBody,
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

export function fetchInvoice(id: string, signal?: AbortSignal): Promise<InvoiceDetail> {
  return request(`/api/invoices/${encodeURIComponent(id)}`, InvoiceDetailSchema, { signal });
}

/** Where the invoice's original PDF is served (for an `<iframe>`). */
export function invoicePdfUrl(id: string): string {
  return `/api/invoices/${encodeURIComponent(id)}/pdf`;
}

const postJson = (body: unknown): RequestInit => ({
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

/**
 * Corrects a flagged invoice's fields (money in cents); answers with the
 * invoice as the rules now see it, flags and history updated.
 */
export function updateInvoiceFields(id: string, body: EditFieldsBody): Promise<InvoiceDetail> {
  return request(`/api/invoices/${encodeURIComponent(id)}`, InvoiceDetailSchema, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

/** Approves a flagged invoice, which posts it; answers with the updated invoice. */
export function approveInvoice(id: string, body: ApproveBody): Promise<InvoiceDetail> {
  return request(
    `/api/invoices/${encodeURIComponent(id)}/approve`,
    InvoiceDetailSchema,
    postJson(body),
  );
}

/** Rejects a flagged invoice with a reason; answers with the updated invoice. */
export function rejectInvoice(id: string, body: RejectBody): Promise<InvoiceDetail> {
  return request(
    `/api/invoices/${encodeURIComponent(id)}/reject`,
    InvoiceDetailSchema,
    postJson(body),
  );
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
