/**
 * The MCP server over stdio, for Claude Code, Claude Desktop or MCP Inspector:
 * the review queue of one company, through the HTTP API only (start the API
 * server with `pnpm dev` first). Usage: `pnpm --silent mcp`.
 *
 * Configuration, from the environment (the MCP client's config):
 * - `COMPANY_ID` (required): the company whose invoices the agent may see and review.
 * - `API_BASE_URL`: the server, by default `http://127.0.0.1:3000`.
 *
 * stdout carries the protocol; anything else goes to stderr.
 */
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createHttpReviewApi } from "./http-review-api.ts";
import { createReviewMcpServer } from "./tools.ts";

const companyId = process.env.COMPANY_ID?.trim();
if (!companyId) {
  console.error("COMPANY_ID is not set: the MCP server needs the company to work for.");
  process.exit(1);
}
const baseUrl = process.env.API_BASE_URL || "http://127.0.0.1:3000";

const server = createReviewMcpServer(createHttpReviewApi({ baseUrl, companyId }));
await server.connect(new StdioServerTransport());
console.error(`Invoice review MCP server: company ${companyId}, API ${baseUrl}`);
