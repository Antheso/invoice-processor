import type { FastifyInstance, FastifyReply } from "fastify";
import {
  ApproveBodySchema,
  postInvoice,
  RejectBodySchema,
  type Flag,
} from "@invoice-processor/core";
import { z } from "zod";
import type { AppDeps } from "../app.ts";
import { invoiceNotFound, toDetail, type InvoiceParams } from "./invoices.ts";

/**
 * Approving and rejecting flagged invoices. The rules are enforced here, for
 * every caller (the UI, the MCP server):
 *
 * - `400`: malformed body (reject without a reason, a non-string override reason)
 * - `404`: no such invoice for the company
 * - `409`: the invoice's state doesn't allow it: not `flagged`, hard flags
 *   remain (`posting_failed` excepted: approving retries the posting), or
 *   another approve / reject of it is in progress
 * - `422`: approving with soft flags but no override reason
 * - `200`: the updated invoice detail. After an approve whose posting failed,
 *   it is still `flagged`, with a fresh `posting_failed` flag.
 */
export function reviewRoutes(
  api: FastifyInstance,
  deps: Pick<AppDeps, "createAccountingClient">,
): void {
  /** Invoices with an approve or reject in progress, so one isn't posted twice. */
  const inProgress = new Set<string>();

  const conflict = (reply: FastifyReply, error: string) => reply.status(409).send({ error });
  const notFlagged = (reply: FastifyReply, status: string) =>
    conflict(reply, `Only flagged invoices can be reviewed; this one is ${status}.`);

  api.post<InvoiceParams>("/invoices/:id/approve", async (request, reply) => {
    const body = ApproveBodySchema.safeParse(request.body ?? {});
    if (!body.success) return reply.status(400).send({ error: z.prettifyError(body.error) });
    const { companyId, store } = request.scope;
    const { id } = request.params;
    const invoice = store.getInvoice(companyId, id);
    if (!invoice) return invoiceNotFound(reply, id);
    if (invoice.status !== "flagged") return notFlagged(reply, invoice.status);

    const blocking = invoice.flags.filter(
      (flag) => flag.severity === "hard" && flag.code !== "posting_failed",
    );
    if (blocking.length > 0) {
      return conflict(
        reply,
        `Hard flags block approval: ${blocking.map((flag) => flag.code).join(", ")}.`,
      );
    }
    if (invoice.fields === null) return conflict(reply, "The invoice has no extracted fields.");
    const overrideReason = body.data.overrideReason ?? null;
    if (invoice.flags.some((flag) => flag.severity === "soft") && overrideReason === null) {
      return reply
        .status(422)
        .send({ error: "An override reason is required to approve with soft flags." });
    }

    const key = `${companyId}:${id}`;
    if (inProgress.has(key)) return conflict(reply, "This invoice is already being reviewed.");
    inProgress.add(key);
    try {
      const outcome = await postInvoice(
        deps.createAccountingClient(),
        { companyId, id, fields: invoice.fields },
        store.listSuppliers(companyId),
      );
      // A previous posting failure is replaced by this attempt's outcome.
      const flags: Flag[] = invoice.flags.filter((flag) => flag.code !== "posting_failed");
      if (outcome.status === "flagged") flags.push(outcome.flag);
      const updated = store.updateInvoice(
        companyId,
        id,
        { status: outcome.status, flags },
        {
          type: "approved",
          overrideReason,
          outcome: outcome.status === "posted" ? "posted" : "posting_failed",
          at: new Date().toISOString(),
        },
      );
      if (!updated) return invoiceNotFound(reply, id);
      return toDetail(store, updated);
    } finally {
      inProgress.delete(key);
    }
  });

  api.post<InvoiceParams>("/invoices/:id/reject", async (request, reply) => {
    const body = RejectBodySchema.safeParse(request.body ?? {});
    if (!body.success) return reply.status(400).send({ error: z.prettifyError(body.error) });
    const { companyId, store } = request.scope;
    const { id } = request.params;
    const invoice = store.getInvoice(companyId, id);
    if (!invoice) return invoiceNotFound(reply, id);
    if (invoice.status !== "flagged") return notFlagged(reply, invoice.status);
    if (inProgress.has(`${companyId}:${id}`)) {
      return conflict(reply, "This invoice is already being reviewed.");
    }

    const updated = store.updateInvoice(
      companyId,
      id,
      { status: "rejected" },
      { type: "rejected", reason: body.data.reason, at: new Date().toISOString() },
    );
    if (!updated) return invoiceNotFound(reply, id);
    return toDetail(store, updated);
  });
}
