#!/usr/bin/env node
/**
 * postale-mcp — MCP server for the postale.io email hosting API.
 *
 * Configuration (environment variables):
 *   POSTALE_API_KEY   (required) API key from https://postale.io/admin/account/api
 *   POSTALE_BASE_URL  (optional) API base URL, defaults to https://postale.io
 *   POSTALE_TIMEOUT   (optional) request timeout in milliseconds, defaults to 30000
 */
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { PostaleClient } from "./client.js";
import { registerTools } from "./tools.js";

const apiKey = process.env.POSTALE_API_KEY;
if (!apiKey) {
  console.error(
    "postale-mcp: the POSTALE_API_KEY environment variable is required.\n" +
      "Get your API key from your postale.io admin panel (Account → API) and set it in your MCP client configuration.",
  );
  process.exit(1);
}

const client = new PostaleClient({
  apiKey,
  baseUrl: process.env.POSTALE_BASE_URL,
  timeoutMs: process.env.POSTALE_TIMEOUT ? Number(process.env.POSTALE_TIMEOUT) : undefined,
});

const server = new McpServer({
  name: "postale",
  version: "1.0.0",
});

registerTools(server, client);

const transport = new StdioServerTransport();
await server.connect(transport);
console.error("postale-mcp: server running on stdio");
