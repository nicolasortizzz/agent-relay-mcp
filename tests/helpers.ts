import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { GrokBotAdapter } from "../src/adapters/grok-bot.js";
import { startRelayServer, type StartedRelay } from "../src/http.js";

export interface FakeGrok {
  url: string;
  close: () => Promise<void>;
  calls: Array<{ authorization: string | undefined; body: unknown }>;
}

export async function startFakeGrokBot(options?: { delayMs?: number; fail?: boolean }): Promise<FakeGrok> {
  const calls: FakeGrok["calls"] = [];
  const server = createServer((req, res) => {
    void handle(req, res);
  });

  async function handle(req: IncomingMessage, res: ServerResponse) {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    const raw = Buffer.concat(chunks).toString("utf8");
    const body = raw ? (JSON.parse(raw) as { relay?: Record<string, string> }) : {};
    calls.push({ authorization: req.headers.authorization, body });

    if (req.headers.authorization !== "Bearer test-webhook-secret") {
      res.writeHead(401, { "content-type": "application/json" });
      res.end(JSON.stringify({ code: "error", message: "Invalid API key" }));
      return;
    }

    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ success: true, runUuid: "run_test" }));

    const relay = body.relay;
    if (!relay?.callback_url || !relay.callback_token || !relay.thread_id) return;

    const post = async (payload: unknown) => {
      await fetch(relay.callback_url!, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${relay.callback_token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
      });
    };

    setTimeout(() => {
      void (async () => {
        try {
          await post({ type: "progress", text: "Working on it." });
          if (options?.fail) {
            await post({ type: "error", text: "Fake Grok Bot failed." });
            return;
          }
          await post({ type: "reply", text: `Grok Bot reply: ${relay.message}` });
        } catch {
          // The relay may already be closed after a failed assertion.
        }
      })();
    }, options?.delayMs ?? 30);
  }

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Fake webhook did not bind");
  return {
    url: `http://127.0.0.1:${address.port}/webhook`,
    calls,
    close: () =>
      new Promise((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      }),
  };
}

export async function startTestRelay(webhookUrl: string, port: number): Promise<StartedRelay> {
  return startRelayServer(
    {
      port,
      host: "127.0.0.1",
      publicUrl: `http://127.0.0.1:${port}`,
      store: "memory",
      clientToken: "test-client-token",
      signingSecret: "test-signing-secret",
      grokBotWebhookUrl: webhookUrl,
      grokBotWebhookSecret: "test-webhook-secret",
      relayUrl: `http://127.0.0.1:${port}`,
    },
    new GrokBotAdapter({ webhookUrl, webhookSecret: "test-webhook-secret" }),
  );
}
