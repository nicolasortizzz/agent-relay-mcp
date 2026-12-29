import { createServer } from "node:http";
import { toNodeHandler } from "@modelcontextprotocol/node";
import { createMcpHandler } from "@modelcontextprotocol/server";
import { GrokBotAdapter } from "./adapters/grok-bot.js";
import { UnconfiguredAdapter } from "./adapters/unconfigured.js";
import type { AgentAdapter } from "./adapters/types.js";
import { loadConfig, type RelayConfig } from "./config.js";
import { bearerToken, safeEqual } from "./crypto.js";
import { createRelayApp } from "./relay/app.js";
import { RelayService } from "./relay/service.js";
import { createStore } from "./store/index.js";
import { createRelayMcpServer } from "./mcp/server.js";

export interface StartedRelay {
  config: RelayConfig;
  close: () => Promise<void>;
  url: string;
}

export async function startRelayServer(overrides: Partial<RelayConfig> = {}, adapter?: AgentAdapter): Promise<StartedRelay> {
  const config = loadConfig(overrides);
  const store = await createStore(config);
  const resolvedAdapter =
    adapter ??
    (config.grokBotWebhookUrl && config.grokBotWebhookSecret
      ? new GrokBotAdapter({
          webhookUrl: config.grokBotWebhookUrl,
          webhookSecret: config.grokBotWebhookSecret,
        })
      : new UnconfiguredAdapter());
  const service = new RelayService(store, resolvedAdapter, config);
  const relay = createRelayApp(service, config);

  const mcp = createMcpHandler(() =>
    createRelayMcpServer({
      relayUrl: "http://relay.internal",
      clientToken: config.clientToken,
      fetchImpl: (input, init) => relay.fetch(new Request(input, init)),
    }),
  );
  const nodeMcp = toNodeHandler(mcp);

  const server = createServer((req, res) => {
    const host = req.headers.host ?? "";
    if (!hostAllowed(host, config)) {
      res.writeHead(403, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: "Host not allowed" }));
      return;
    }

    const url = new URL(req.url ?? "/", `http://${host || "127.0.0.1"}`);
    if (url.pathname === "/mcp") {
      if (config.mcpHttpToken) {
        const token = bearerToken(headerValue(req.headers.authorization));
        if (!token || !safeEqual(token, config.mcpHttpToken)) {
          res.writeHead(401, { "content-type": "application/json" });
          res.end(JSON.stringify({ error: "Invalid MCP token" }));
          return;
        }
      }
      void nodeMcp(req, res);
      return;
    }

    void readNodeBody(req).then(async (body) => {
      const request = nodeRequestToWeb(req, url, body);
      const response = await relay.fetch(request);
      res.writeHead(response.status, Object.fromEntries(response.headers.entries()));
      res.end(Buffer.from(await response.arrayBuffer()));
    });
  });

  await new Promise<void>((resolve) => {
    server.listen(config.port, config.host, () => resolve());
  });

  return {
    config,
    url: `http://127.0.0.1:${config.port}`,
    close: async () => {
      await mcp.close();
      await store.close?.();
      await new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      });
    },
  };
}

function hostAllowed(hostHeader: string, config: RelayConfig): boolean {
  const hostname = hostHeader.split(":")[0]?.toLowerCase() ?? "";
  if (!hostname) return false;
  if (hostname === "localhost" || hostname === "127.0.0.1" || hostname === "::1") return true;
  if (config.allowedHosts.includes(hostname)) return true;
  try {
    const publicHost = new URL(config.publicUrl).hostname.toLowerCase();
    if (publicHost === hostname) return true;
  } catch {
    // Ignore a malformed PUBLIC_URL and fall through.
  }
  // A public bind with no allowlist accepts the platform Host header.
  return config.allowedHosts.length === 0 && config.host !== "127.0.0.1" && config.host !== "localhost";
}

function headerValue(value: string | string[] | undefined): string | null {
  if (Array.isArray(value)) return value[0] ?? null;
  return value ?? null;
}

async function readNodeBody(req: import("node:http").IncomingMessage): Promise<Buffer | undefined> {
  const method = req.method ?? "GET";
  if (method === "GET" || method === "HEAD") return undefined;
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

function nodeRequestToWeb(req: import("node:http").IncomingMessage, url: URL, body?: Buffer): Request {
  const headers = new Headers();
  for (const [key, value] of Object.entries(req.headers)) {
    if (typeof value === "string") headers.set(key, value);
    else if (Array.isArray(value)) headers.set(key, value.join(", "));
  }
  return new Request(url, {
    method: req.method ?? "GET",
    headers,
    body,
  });
}
