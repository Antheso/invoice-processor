import Fastify, { type FastifyInstance } from "fastify";
import { appName } from "@invoice-processor/core";

export function buildApp(): FastifyInstance {
  const app = Fastify({ logger: false });

  app.get("/api/health", () => ({ status: "ok", name: appName }));

  return app;
}
