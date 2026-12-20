import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import {
  approvalBlockers,
  ApproveBodySchema,
  correctInvoice,
  EditFieldsBodySchema,
  needsOverrideReason,
  postInvoice,
  RejectBodySchema,
  type Flag,
  type Invoice,
} from "@invoice-processor/core";
import { z } from "zod";
import type { AppDeps } from "../app.ts";
import { invoiceNotFound, toDetail, type InvoiceParams } from "./invoices.ts";

/**
 * Correcting, approving and rejecting flagged invoices. The rules are
 * enforced here, for every caller (the UI, the MCP server):
 *
 * - `400`: malformed body (reject without a reason, a non-string override
 *   reason, edited fields that don't fit the schema)
 * - `404`: no such invoice for the company
 * - `409`: the invoice's state doesn't allow it: not `flagged`, hard flags
 *   remain (`posting_failed` excepted: approving retries the posting), or
 *   another approve / reject of it is in progress
 * - `422`: approving with soft flags but no override reason
 * - `200`: the updated invoice detail. After an edit, its flags are the
 *   rules' fresh verdict on the corrected fields. After an approve whose posting failed,
 *   it is still `flagged`, with a fresh `posting_failed` flag.
 */
export function reviewRoutes(
  api: FastifyInstance,
  deps: Pick<AppDeps, "createAccountingClient">,
): void {
  /**
   * Invoices with an approve or reject in progress (`companyId:id`), so two
   * approves can't both post one invoice. In memory: enough for the one
   * server process of the prototype.
   */
  const inProgress = new Set<string>();

  const conflict = (reply: FastifyReply, error: string) => reply.status(409).send({ error });

  /**
   * Parses the body and loads the invoice, which must be flagged and not
   * under review already; on any failure the reply is sent and `null` returned.
   */
  function reviewable<T>(
    request: FastifyRequest<InvoiceParams>,
    reply: FastifyReply,
    schema: z.ZodType<T>,
  ): { invoice: Invoice; body: T; key: string } | null {
    const body = schema.safeParse(request.body ?? {});
    if (!body.success) {
      reply.status(400).send({ error: z.prettifyError(body.error) });
      return null;
    }
    const { companyId, store } = request.scope;
    const { id } = request.params;
    const invoice = store.getInvoice(companyId, id);
    if (!invoice) {
      invoiceNotFound(reply, id);
      return null;
    }
    if (invoice.status !== "flagged") {
      conflict(reply, `Only flagged invoices can be reviewed; this one is ${invoice.status}.`);
      return null;
    }
    const key = `${companyId}:${id}`;
    if (inProgress.has(key)) {
      conflict(reply, "This invoice is already being reviewed.");
      return null;
    }
    return { invoice, body: body.data, key };
  }

  api.post<InvoiceParams>("/invoices/:id/approve", async (request, reply) => {
    const loaded = reviewable(request, reply, ApproveBodySchema);
    if (!loaded) return reply;
    const { invoice, key } = loaded;

    const blocking = approvalBlockers(invoice.flags);
    if (blocking.length > 0) {
      return conflict(
        reply,
        `Hard flags block approval: ${blocking.map((flag) => flag.code).join(", ")}.`,
      );
    }
    if (invoice.fields === null) return conflict(reply, "The invoice has no extracted fields.");
    // Recorded only when it overrides something.
    const overrideReason = needsOverrideReason(invoice.flags)
      ? (loaded.body.overrideReason ?? null)
      : null;
    if (needsOverrideReason(invoice.flags) && overrideReason === null) {
      return reply
        .status(422)
        .send({ error: "An override reason is required to approve with soft flags." });
    }

    const { companyId, store } = request.scope;
    inProgress.add(key);
    try {
      const outcome = await postInvoice(
        deps.createAccountingClient(),
        { companyId, id: invoice.id, fields: invoice.fields },
        store.listSuppliers(companyId),
      );
      // A previous posting failure is replaced by this attempt's outcome.
      const flags: Flag[] = invoice.flags.filter((flag) => flag.code !== "posting_failed");
      if (outcome.status === "flagged") flags.push(outcome.flag);
      const updated = store.updateInvoice(
        companyId,
        invoice.id,
        { status: outcome.status, flags },
        {
          type: "approved",
          overrideReason,
          outcome: outcome.status === "posted" ? "posted" : "posting_failed",
          at: new Date().toISOString(),
        },
      );
      if (!updated) return invoiceNotFound(reply, invoice.id);
      return toDetail(store, updated);
    } finally {
      inProgress.delete(key);
    }
  });

  /**
   * Corrects the fields: the rules run again and their flags replace the
   * invoice's; the changes are recorded in the review history, and the
   * original extraction is left as it was.
   */
  api.patch<InvoiceParams>("/invoices/:id", async (request, reply) => {
    const loaded = reviewable(request, reply, EditFieldsBodySchema);
    if (!loaded) return reply;
    const { invoice, body } = loaded;
    const { companyId, store } = request.scope;
    const company = store.getCompany(companyId);
    if (!company) throw new Error(`Unknown company: ${companyId}`);

    const corrected = correctInvoice(
      invoice,
      body,
      {
        company,
        suppliers: store.listSuppliers(companyId),
        invoices: store.listInvoices(companyId),
      },
      new Date().toISOString(),
    );
    const updated = store.updateInvoice(
      companyId,
      invoice.id,
      { fields: corrected.fields, flags: corrected.flags },
      corrected.event ?? undefined,
    );
    if (!updated) return invoiceNotFound(reply, invoice.id);
    return toDetail(store, updated);
  });

  api.post<InvoiceParams>("/invoices/:id/reject", async (request, reply) => {
    const loaded = reviewable(request, reply, RejectBodySchema);
    if (!loaded) return reply;
    const { invoice, body } = loaded;
    const { companyId, store } = request.scope;

    const updated = store.updateInvoice(
      companyId,
      invoice.id,
      { status: "rejected" },
      { type: "rejected", reason: body.reason, at: new Date().toISOString() },
    );
    if (!updated) return invoiceNotFound(reply, invoice.id);
    return toDetail(store, updated);
  });
}
