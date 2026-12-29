import { createMcpHandler } from "@modelcontextprotocol/server";
import { GrokBotAdapter } from "./adapters/grok-bot.js";
import { UnconfiguredAdapter } from "./adapters/unconfigured.js";
import type { RelayConfig } from "./config.js";
import { authorizeMcp, matchMcpPath, publicPathname } from "./mcp-path.js";
import { createRelayMcpServer } from "./mcp/server.js";
import { createRelayApp } from "./relay/app.js";
import { RelayService } from "./relay/service.js";
import type { RelayStore } from "./store/types.js";

/** Web-standard handler for Vercel and Cloudflare Workers. Stateless per request. */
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
  const maxWaitSeconds = Math.max(1, Math.floor(config.maxWaitMs / 1000));
  const mcp = createMcpHandler(
    () =>
      createRelayMcpServer({
        relayUrl: "http://relay.internal",
        clientToken: config.clientToken,
        defaultWaitSeconds: config.defaultWaitSeconds,
        maxWaitSeconds,
        fetchImpl: (input, init) => relay.fetch(new Request(input, init)),
      }),
    { responseMode: "json" },
  );

  return {
    async fetch(request: Request): Promise<Response> {
      const url = new URL(request.url);
      const pathname = publicPathname(url);
      const mcpPath = matchMcpPath(pathname);
      if (mcpPath.matched) {
        const denied = authorizeMcp(request, config, mcpPath.pathSecret);
        if (denied) return denied;
        const mcpUrl = new URL(request.url);
        mcpUrl.pathname = "/mcp";
        return mcp.fetch(new Request(mcpUrl, request));
      }
      if (pathname !== url.pathname) {
        const rewritten = new URL(request.url);
        rewritten.pathname = pathname;
        return relay.fetch(new Request(rewritten, request));
      }
      return relay.fetch(request);
    },
  };
}
