import type { FastifyInstance } from "fastify";
import {
  InvoiceListQuerySchema,
  type Invoice,
  type InvoiceListItem,
  type InvoiceListResponse,
} from "@invoice-processor/core";
import { z } from "zod";

function toListItem(invoice: Invoice): InvoiceListItem {
  return {
    id: invoice.id,
    fileName: invoice.fileName,
    supplierName: invoice.fields?.supplierName ?? null,
    invoiceNumber: invoice.fields?.invoiceNumber ?? null,
    grossTotal: invoice.fields?.grossTotal ?? null,
    status: invoice.status,
    flagCount: invoice.flags.length,
    flagCodes: invoice.flags.map((flag) => flag.code),
    createdAt: invoice.createdAt,
  };
}

export function invoiceRoutes(api: FastifyInstance): void {
  api.get("/invoices", async (request, reply) => {
    const query = InvoiceListQuerySchema.safeParse(request.query);
    if (!query.success) {
      return reply.status(400).send({ error: z.prettifyError(query.error) });
    }
    const { companyId, store } = request.scope;
    const { status } = query.data;
    const invoices = store
      .listInvoices(companyId)
      .filter((invoice) => status === undefined || invoice.status === status)
      .map(toListItem);
    return { invoices } satisfies InvoiceListResponse;
  });
}
