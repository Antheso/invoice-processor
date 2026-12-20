import { createHash } from "node:crypto";
import type { FastifyInstance, FastifyReply } from "fastify";
import {
  InvoiceListQuerySchema,
  type Invoice,
  type InvoiceDetail,
  type InvoiceListItem,
  type InvoiceListResponse,
} from "@invoice-processor/core";
import { readInboxPdf } from "@invoice-processor/core/pipeline";
import type { Store } from "@invoice-processor/core/store";
import { z } from "zod";
import type { AppDeps } from "../app.ts";

/** The `:id` route parameter. */
export type InvoiceParams = { Params: { id: string } };

/** Replies 404 for an id the company has no invoice with. */
export function invoiceNotFound(reply: FastifyReply, id: string) {
  return reply.status(404).send({ error: `Invoice not found: ${id}` });
}

/** The invoice with its original extraction and review history. */
export function toDetail(store: Store, invoice: Invoice): InvoiceDetail {
  const extraction = store.getExtraction(invoice.companyId, invoice.id);
  if (!extraction) throw new Error(`Invoice ${invoice.id} has no stored extraction`);
  return {
    ...invoice,
    extraction,
    history: store.listReviewEvents(invoice.companyId, invoice.id),
  };
}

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

export function invoiceRoutes(api: FastifyInstance, deps: Pick<AppDeps, "inboxDir">): void {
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

  api.get<InvoiceParams>("/invoices/:id", async (request, reply) => {
    const { companyId, store } = request.scope;
    const invoice = store.getInvoice(companyId, request.params.id);
    if (!invoice) return invoiceNotFound(reply, request.params.id);
    return toDetail(store, invoice);
  });

  /**
   * The original PDF, looked up by invoice id: the file name comes from the
   * stored invoice, never from the request, and is read from the inbox only
   * (no separators, no symlinks). The file must still hash to the stored
   * SHA-256, so a different file under the same name is never shown as the
   * original. `pnpm run reset` refills the inbox under the same file names and
   * clears the database, so the files stay in place for the invoices it
   * creates. Served inline (for the review page's `<iframe>`).
   */
  api.get<InvoiceParams>("/invoices/:id/pdf", async (request, reply) => {
    const { companyId, store } = request.scope;
    const invoice = store.getInvoice(companyId, request.params.id);
    if (!invoice) return invoiceNotFound(reply, request.params.id);

    let pdf: Uint8Array;
    try {
      pdf = readInboxPdf(deps.inboxDir, invoice.fileName);
    } catch {
      return reply.status(404).send({ error: "The original PDF is no longer in the inbox." });
    }
    if (createHash("sha256").update(pdf).digest("hex") !== invoice.sha256) {
      return reply
        .status(404)
        .send({ error: "The PDF in the inbox under this name is not the original anymore." });
    }
    return reply
      .type("application/pdf")
      .header(
        "content-disposition",
        `inline; filename*=UTF-8''${encodeURIComponent(invoice.fileName)}`,
      )
      .header("x-content-type-options", "nosniff")
      .send(Buffer.from(pdf));
  });
}
