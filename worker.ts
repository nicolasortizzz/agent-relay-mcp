import { loadConfig } from "./src/config.js";
import { createFetchApp } from "./src/fetch-app.js";
import { UpstashStore } from "./src/store/upstash.js";

interface WorkerEnv {
  PUBLIC_URL?: string;
  RELAY_CLIENT_TOKEN?: string;
  RELAY_SIGNING_SECRET?: string;
  GROK_BOT_WEBHOOK_URL?: string;
  GROK_BOT_WEBHOOK_SECRET?: string;
  MCP_HTTP_TOKEN?: string;
  MCP_PATH_SECRET?: string;
  UPSTASH_REDIS_REST_URL?: string;
  UPSTASH_REDIS_REST_TOKEN?: string;
}

export default {
  async fetch(request: Request, env: WorkerEnv): Promise<Response> {
    if (!env.RELAY_CLIENT_TOKEN || !env.RELAY_SIGNING_SECRET) {
      return Response.json({ error: "Relay secrets are not configured" }, { status: 500 });
    }
    const config = loadConfig({
      store: "upstash",
      publicUrl: env.PUBLIC_URL || new URL(request.url).origin,
      clientToken: env.RELAY_CLIENT_TOKEN,
      signingSecret: env.RELAY_SIGNING_SECRET,
      grokBotWebhookUrl: env.GROK_BOT_WEBHOOK_URL || "",
      grokBotWebhookSecret: env.GROK_BOT_WEBHOOK_SECRET || "",
      mcpHttpToken: env.MCP_HTTP_TOKEN || "",
      mcpPathSecret: env.MCP_PATH_SECRET || "",
      upstashUrl: (env.UPSTASH_REDIS_REST_URL || "").replace(/\/$/, ""),
      upstashToken: env.UPSTASH_REDIS_REST_TOKEN || "",
    });
    const app = createFetchApp(config, new UpstashStore(config.upstashUrl, config.upstashToken));
    return app.fetch(request);
  },
};
