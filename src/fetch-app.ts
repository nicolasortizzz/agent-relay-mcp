import { createMcpHandler } from "@modelcontextprotocol/server";
import { GrokBotAdapter } from "./adapters/grok-bot.js";
import { UnconfiguredAdapter } from "./adapters/unconfigured.js";
import type { RelayConfig } from "./config.js";
import { bearerToken, safeEqual } from "./crypto.js";
import { createRelayMcpServer } from "./mcp/server.js";
import { createRelayApp } from "./relay/app.js";
import { RelayService } from "./relay/service.js";
import type { RelayStore } from "./store/types.js";

/** Web-standard handler for Vercel and Cloudflare Workers. */
export function createFetchApp(config: RelayConfig, store: RelayStore) {
  const adapter =
    config.grokBotWebhookUrl && config.grokBotWebhookSecret
      ? new GrokBotAdapter({
          webhookUrl: config.grokBotWebhookUrl,
          webhookSecret: config.grokBotWebhookSecret,
        })
      : new UnconfiguredAdapter();
  const service = new RelayService(store, adapter, config);
  const relay = createRelayApp(service, config);
  const mcp = createMcpHandler(() =>
    createRelayMcpServer({
      relayUrl: "http://relay.internal",
      clientToken: config.clientToken,
      fetchImpl: (input, init) => relay.fetch(new Request(input, init)),
    }),
  );

  return {
    async fetch(request: Request): Promise<Response> {
      const url = new URL(request.url);
      if (url.pathname === "/mcp") {
        if (config.mcpHttpToken) {
          const token = bearerToken(request.headers.get("authorization"));
          if (!token || !safeEqual(token, config.mcpHttpToken)) {
            return Response.json({ error: "Invalid MCP token" }, { status: 401 });
          }
        }
        return mcp.fetch(request);
      }
      return relay.fetch(request);
    },
  };
}
