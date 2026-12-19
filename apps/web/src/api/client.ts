/**
 * A small typed client for the server's `/api`. Responses are checked
 * against the shared Zod schemas from core; errors carry the server's message.
 */
import {
  ApiErrorSchema,
  InvoiceListResponseSchema,
  PipelineRunResponseSchema,
  type InvoiceListItem,
  type InvoiceStatus,
  type PipelineRunResponse,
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

async function request<T>(path: string, schema: z.ZodType<T>, init?: RequestInit): Promise<T> {
  const response = await fetch(`/api${path}`, {
    ...init,
    headers: { Accept: "application/json", ...init?.headers },
  });
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const error = ApiErrorSchema.safeParse(body);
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
  const { invoices } = await request(`/invoices${query}`, InvoiceListResponseSchema, { signal });
  return invoices;
}

export function runPipeline(): Promise<PipelineRunResponse> {
  return request("/pipeline/run", PipelineRunResponseSchema, { method: "POST" });
}

/** A message for people from anything a request threw. */
export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
