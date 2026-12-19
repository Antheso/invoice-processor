import { existsSync } from "node:fs";
import type { FastifyInstance } from "fastify";
import type { Extractor, PipelineRunResponse } from "@invoice-processor/core";
import { runPipeline } from "@invoice-processor/core/pipeline";

export function pipelineRoutes(
  api: FastifyInstance,
  deps: { inboxDir: string; createExtractor: () => Extractor },
): void {
  /** Companies with a run in progress; a second run would race the first for the same files. */
  const running = new Set<string>();

  api.post("/pipeline/run", async (request, reply) => {
    const { companyId, store } = request.scope;

    let extractor: Extractor;
    try {
      extractor = deps.createExtractor();
    } catch (error) {
      return reply.status(503).send({
        error: `Extraction is not configured: ${error instanceof Error ? error.message : String(error)}`,
      });
    }
    if (!existsSync(deps.inboxDir)) {
      return reply.status(503).send({ error: "No inbox folder; run `pnpm run reset` to fill it." });
    }
    if (running.has(companyId)) {
      return reply.status(409).send({ error: "A pipeline run is already in progress." });
    }

    running.add(companyId);
    try {
      const summary = await runPipeline({ store, extractor, companyId, inboxDir: deps.inboxDir });
      return summary satisfies PipelineRunResponse;
    } finally {
      running.delete(companyId);
    }
  });
}
