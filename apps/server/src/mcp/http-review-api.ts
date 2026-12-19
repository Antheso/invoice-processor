/**
 * The review API over HTTP: the same `/api` routes the review UI calls, for
 * one company (sent as `X-Company-Id`). Responses are checked against the
 * shared Zod schemas; refusals carry the API's message.
 */
import {
  ApiErrorBodySchema,
  InvoiceDetailSchema,
  InvoiceListResponseSchema,
} from "@invoice-processor/core";
import type { z } from "zod";
import { COMPANY_HEADER } from "../api/company-scope.ts";
import { networkMessage } from "../mock-erp/http-client.ts";
import { ReviewApiError, type ReviewApi } from "./review-api.ts";

/** How long to wait for the API; an approval includes posting to the ERP. */
const TIMEOUT_MS = 30_000;

export function createHttpReviewApi(options: {
  /** Where the server runs, e.g. `http://127.0.0.1:3000`. */
  baseUrl: string;
  companyId: string;
  /** For tests. */
  fetchImpl?: typeof fetch;
}): ReviewApi {
  const { companyId, fetchImpl = fetch } = options;
  const baseUrl = options.baseUrl.replace(/\/+$/, "");

  async function request<T>(
    path: string,
    schema: z.ZodType<T>,
    init: { method?: "GET" | "POST"; body?: unknown } = {},
  ): Promise<T> {
    const url = `${baseUrl}/api${path}`;
    let response: Response;
    try {
      response = await fetchImpl(url, {
        method: init.method ?? "GET",
        headers: {
          Accept: "application/json",
          [COMPANY_HEADER]: companyId,
          ...(init.body === undefined ? {} : { "Content-Type": "application/json" }),
        },
        body: init.body === undefined ? undefined : JSON.stringify(init.body),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (error) {
      throw new ReviewApiError(`${url}: ${networkMessage(error)}`, null);
    }
    const body: unknown = await response.json().catch(() => null);
    if (!response.ok) {
      const error = ApiErrorBodySchema.safeParse(body);
      throw new ReviewApiError(
        error.success ? error.data.error : `Request failed (${response.status})`,
        response.status,
      );
    }
    return schema.parse(body);
  }

  const invoicePath = (id: string) => `/invoices/${encodeURIComponent(id)}`;

  return {
    async listFlaggedInvoices() {
      const { invoices } = await request("/invoices?status=flagged", InvoiceListResponseSchema);
      return invoices;
    },
    getInvoice: (id) => request(invoicePath(id), InvoiceDetailSchema),
    approveInvoice: (id, body) =>
      request(`${invoicePath(id)}/approve`, InvoiceDetailSchema, { method: "POST", body }),
    rejectInvoice: (id, body) =>
      request(`${invoicePath(id)}/reject`, InvoiceDetailSchema, { method: "POST", body }),
  };
}
