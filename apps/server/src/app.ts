import Fastify, { type FastifyInstance } from "fastify";
import { appName, type AccountingClient, type Extractor } from "@invoice-processor/core";
import type { Store } from "@invoice-processor/core/store";
import { companyScope } from "./api/company-scope.ts";
import { invoiceRoutes } from "./api/invoices.ts";
import { pipelineRoutes } from "./api/pipeline.ts";
import { reviewRoutes } from "./api/review.ts";
import type { Ledger } from "./mock-erp/ledger.ts";
import { mockErpRoutes } from "./mock-erp/routes.ts";

/** What the app needs from the outside; tests pass an in-memory store and a stub extractor. */
export type AppDeps = {
  /**
   * Opens the store for one request; the app closes it when the response is
   * sent. Opening per request means `pnpm run reset` (which replaces the
   * database file) needs no server restart.
   */
  openStore: () => Store;
  /** The company used when a request has no `X-Company-Id` header. */
  defaultCompanyId: string;
  /** The pipeline's input folder. */
  inboxDir: string;
  /** Called on each pipeline run; throws when extraction isn't configured (no API key). */
  createExtractor: () => Extractor;
  /** Opens the mock ERP's ledger for one request; closed like the store. */
  openLedger: () => Ledger;
  /**
   * Where pipeline runs and approvals post invoices: the mock ERP over HTTP, so posting
   * only works while the server is listening at its configured address.
   */
  createAccountingClient: () => AccountingClient;
};

/** Sends errors as `{ error }`; client errors keep their message, others don't leak details. */
function sendJsonError(instance: FastifyInstance): void {
  instance.setErrorHandler((error: unknown, request, reply) => {
    request.log.error(error);
    const statusCode =
      error instanceof Error && "statusCode" in error && typeof error.statusCode === "number"
        ? error.statusCode
        : 500;
    const message =
      statusCode < 500 && error instanceof Error ? error.message : "Internal server error";
    reply.status(statusCode).send({ error: message });
  });
}

export function buildApp(deps: AppDeps, options: { logger?: boolean } = {}): FastifyInstance {
  const app = Fastify({ logger: options.logger ?? false });

  app.get("/api/health", () => ({ status: "ok", name: appName }));

  // Every route registered in here is scoped to one company (see companyScope).
  app.register(
    async (api) => {
      sendJsonError(api);
      companyScope(api, deps);
      invoiceRoutes(api, deps);
      reviewRoutes(api, deps);
      pipelineRoutes(api, deps);
    },
    { prefix: "/api" },
  );

  // The mock ERP: a stand-in for a separate accounting system, scoped by
  // company the same way.
  app.register(
    async (erp) => {
      sendJsonError(erp);
      companyScope(erp, deps);
      mockErpRoutes(erp, deps);
    },
    { prefix: "/mock-erp" },
  );

  return app;
}
