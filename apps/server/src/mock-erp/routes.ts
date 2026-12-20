import type { FastifyInstance } from "fastify";
import {
  NewLedgerEntrySchema,
  normalizeVatNumber,
  type LedgerListResponse,
} from "@invoice-processor/core";
import { z } from "zod";
import type { AppDeps } from "../app.ts";
import type { Ledger } from "./ledger.ts";

declare module "fastify" {
  interface FastifyRequest {
    /** The mock ERP's ledger; set for every route inside `/mock-erp`. */
    ledger: Ledger;
  }
}

/**
 * The mock ERP: an accounting system the pipeline posts to over HTTP. Its
 * routes must run inside a company-scoped context (see `companyScope`); the
 * ledger is opened per request and closed when the reply is sent.
 */
export function mockErpRoutes(erp: FastifyInstance, deps: Pick<AppDeps, "openLedger">): void {
  erp.decorateRequest("ledger", null as unknown as Ledger);
  erp.addHook("onRequest", async (request) => {
    request.ledger = deps.openLedger();
  });
  erp.addHook("onSend", async (request) => {
    request.ledger?.close();
  });

  erp.post("/entries", async (request, reply) => {
    const body = NewLedgerEntrySchema.safeParse(request.body);
    if (!body.success) return reply.status(400).send({ error: z.prettifyError(body.error) });
    const entry = request.ledger.createEntry(request.scope.companyId, body.data);
    if (!entry) {
      const vat = normalizeVatNumber(body.data.supplierVatNumber);
      return reply.status(409).send({
        error:
          `Duplicate entry: invoice ${body.data.invoiceNumber} from ` +
          `${vat ? `supplier ${vat}` : "a supplier without a VAT number"} is already in the ledger.`,
      });
    }
    return reply.status(201).send({ entry });
  });

  erp.get("/entries", async (request) => {
    return {
      entries: request.ledger.listEntries(request.scope.companyId),
    } satisfies LedgerListResponse;
  });
}
