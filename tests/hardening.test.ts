import { createServer } from "node:http";
import { afterEach, describe, expect, it } from "vitest";
import { GrokBotAdapter } from "../src/adapters/grok-bot.js";
import { startRelayServer } from "../src/http.js";
import { startFakeGrokBot, startTestRelay } from "./helpers.js";

const cleanups: Array<() => Promise<void>> = [];

afterEach(async () => {
  while (cleanups.length) {
    const close = cleanups.pop();
    if (close) await close();
  }
});

describe("hardening", () => {
  it("does not fire the webhook twice for the same request_id", async () => {
    const grok = await startFakeGrokBot({ delayMs: 200 });
    const relay = await startTestRelay(grok.url, 18791);
    cleanups.push(relay.close, grok.close);

    const send = () =>
      fetch(`${relay.url}/v1/threads`, {
        method: "POST",
        headers: {
          authorization: "Bearer test-client-token",
          "content-type": "application/json",
        },
        body: JSON.stringify({ message: "same task", request_id: "req-1" }),
      });

    const first = (await (await send()).json()) as { thread_id: string };
    const second = (await (await send()).json()) as { thread_id: string };
    expect(second.thread_id).toBe(first.thread_id);
    expect(grok.calls).toHaveLength(1);
  });

  it("accepts a duplicate callback without changing a finished thread", async () => {
    const grok = await startFakeGrokBot();
    const relay = await startTestRelay(grok.url, 18792);
    cleanups.push(relay.close, grok.close);

    const created = await fetch(`${relay.url}/v1/threads`, {
      method: "POST",
      headers: {
        authorization: "Bearer test-client-token",
        "content-type": "application/json",
      },
      body: JSON.stringify({ message: "callback twice" }),
    });
    const thread = (await created.json()) as { thread_id: string };
    await fetch(`${relay.url}/v1/threads/${thread.thread_id}/wait?timeout_ms=3000`, {
      headers: { authorization: "Bearer test-client-token" },
    });

    const { threadCallbackToken } = await import("../src/crypto.js");
    const token = threadCallbackToken("test-signing-secret", thread.thread_id);
    const duplicate = await fetch(`${relay.url}/v1/callbacks/${thread.thread_id}`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ type: "reply", text: "Grok Bot reply: callback twice" }),
    });
    expect(duplicate.status).toBe(200);
    const body = (await duplicate.json()) as { status: string };
    expect(body.status).toBe("done");
  });

  it("requires the MCP path secret when configured", async () => {
    const grok = await startFakeGrokBot();
    const relay = await startRelayServer({
      port: 18793,
      host: "127.0.0.1",
      publicUrl: "http://127.0.0.1:18793",
      store: "memory",
      clientToken: "test-client-token",
      signingSecret: "test-signing-secret",
      grokBotWebhookUrl: grok.url,
      grokBotWebhookSecret: "test-webhook-secret",
      mcpPathSecret: "path-secret-value",
      defaultWaitSeconds: 1,
      maxWaitMs: 2000,
    });
    cleanups.push(relay.close, grok.close);

    const denied = await fetch(`${relay.url}/mcp`, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" }),
    });
    expect(denied.status).toBe(401);

    const allowed = await fetch(`${relay.url}/mcp/path-secret-value`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: {
          protocolVersion: "2025-03-26",
          capabilities: {},
          clientInfo: { name: "path-test", version: "0.0.0" },
        },
      }),
    });
    expect(allowed.status).toBe(200);
  });

  it("retries a webhook 503 and then succeeds", async () => {
    let attempts = 0;
    const server = createServer((_req, res) => {
      attempts += 1;
      if (attempts < 3) {
        res.writeHead(503).end("busy");
        return;
      }
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ success: true, runUuid: "run_retry" }));
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("no port");
    cleanups.push(
      () =>
        new Promise((resolve, reject) => {
          server.close((error) => (error ? reject(error) : resolve()));
        }),
    );

    const adapter = new GrokBotAdapter({
      webhookUrl: `http://127.0.0.1:${address.port}/webhook`,
      webhookSecret: "secret",
      retries: 2,
    });
    const result = await adapter.send({
      threadId: "thr",
      messageId: "msg",
      kind: "request",
      message: "retry",
      callbackUrl: "http://127.0.0.1/callback",
      callbackToken: "token",
      history: [],
    });
    expect(result.accepted).toBe(true);
    expect(attempts).toBe(3);
  });

  it("explains a webhook 401 without retrying", async () => {
    const adapter = new GrokBotAdapter({
      webhookUrl: "http://127.0.0.1:9/webhook",
      webhookSecret: "bad",
      fetchImpl: async () => new Response("no", { status: 401 }),
    });
    const result = await adapter.send({
      threadId: "thr",
      messageId: "msg",
      kind: "request",
      message: "auth",
      callbackUrl: "http://127.0.0.1/callback",
      callbackToken: "token",
      history: [],
    });
    expect(result.accepted).toBe(false);
    expect(result.detail).toContain("401");
  });
});
