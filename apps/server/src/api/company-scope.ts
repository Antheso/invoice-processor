import type { FastifyInstance } from "fastify";
import type { Store } from "@invoice-processor/core/store";

/** The company a request acts for and the store to use for it. */
export type CompanyScope = { companyId: string; store: Store };

declare module "fastify" {
  interface FastifyRequest {
    /** Set for every route inside the scoped `/api` context. */
    scope: CompanyScope;
  }
}

export const COMPANY_HEADER = "x-company-id";

/**
 * Scopes every route of `api` to one company. The company comes from the
 * `X-Company-Id` header, or the configured default without one: a stand-in
 * for a tenant derived from real authentication. An unknown company gets a
 * 404 before any route runs, so no handler sees an unchecked company id.
 */
export function companyScope(
  api: FastifyInstance,
  deps: { openStore: () => Store; defaultCompanyId: string },
): void {
  api.decorateRequest("scope", null as unknown as CompanyScope);

  api.addHook("onRequest", async (request, reply) => {
    const header = request.headers[COMPANY_HEADER];
    const companyId = typeof header === "string" && header !== "" ? header : deps.defaultCompanyId;
    const store = deps.openStore();
    if (!store.getCompany(companyId)) {
      store.close();
      return reply.status(404).send({ error: `Unknown company: ${companyId}` });
    }
    request.scope = { companyId, store };
  });

  api.addHook("onResponse", async (request) => {
    request.scope?.store.close();
  });
}
