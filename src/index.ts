import { startRelayServer } from "./http.js";

const started = await startRelayServer();
const { config } = started;

console.log(`agent-relay-mcp listening on ${started.url}`);
console.log(`MCP Streamable HTTP: ${started.url}/mcp`);
console.log(`Store: ${config.store}`);
console.log(`Callback base: ${config.publicUrl}`);
if (!config.grokBotWebhookUrl || !config.grokBotWebhookSecret) {
  console.log("Grok Bot webhook is not configured. Set GROK_BOT_WEBHOOK_URL and GROK_BOT_WEBHOOK_SECRET.");
}
if (process.env.NODE_ENV !== "production") {
  console.log("Local client token is in RELAY_CLIENT_TOKEN or .data/dev-secrets.json");
}

async function shutdown() {
  await started.close();
  process.exit(0);
}

process.on("SIGINT", () => void shutdown());
process.on("SIGTERM", () => void shutdown());
