import { afterEach, describe, expect, it } from "vitest";
import { startFakeGrokBot, startTestRelay, type FakeGrok } from "./helpers.js";
import type { StartedRelay } from "../src/http.js";

const cleanups: Array<() => Promise<void>> = [];

afterEach(async () => {
  while (cleanups.length) {
    const close = cleanups.pop();
    if (close) await close();
  }
});

async function boot(port: number): Promise<{ relay: StartedRelay; grok: FakeGrok }> {
  const grok = await startFakeGrokBot();
  const relay = await startTestRelay(grok.url, port);
  cleanups.push(relay.close, grok.close);
  return { relay, grok };
}

describe("relay", () => {
  it("rejects client calls without the client token", async () => {
    const { relay } = await boot(18781);
    const response = await fetch(`${relay.url}/v1/threads`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ message: "hello" }),
    });
    expect(response.status).toBe(401);
  });

  it("forwards a request to the fake Grok Bot webhook and stores the callback reply", async () => {
    const { relay, grok } = await boot(18782);
    const created = await fetch(`${relay.url}/v1/threads`, {
      method: "POST",
      headers: {
        authorization: "Bearer test-client-token",
        "content-type": "application/json",
      },
      body: JSON.stringify({ message: "Summarize the handoff" }),
    });
    expect(created.status).toBe(201);
    const thread = (await created.json()) as { thread_id: string; status: string };
    expect(thread.status).toBe("pending");
    expect(grok.calls).toHaveLength(1);
    expect(grok.calls[0]?.authorization).toBe("Bearer test-webhook-secret");

    const waited = await fetch(`${relay.url}/v1/threads/${thread.thread_id}/wait?timeout_ms=3000`, {
      headers: { authorization: "Bearer test-client-token" },
    });
    const body = (await waited.json()) as { status: string; latest_reply?: string };
    expect(body.status).toBe("done");
    expect(body.latest_reply).toContain("Summarize the handoff");
  });

  it("rejects a callback with the wrong thread token", async () => {
    const { relay } = await boot(18783);
    const created = await fetch(`${relay.url}/v1/threads`, {
      method: "POST",
      headers: {
        authorization: "Bearer test-client-token",
        "content-type": "application/json",
      },
      body: JSON.stringify({ message: "token check" }),
    });
    const thread = (await created.json()) as { thread_id: string };
    const response = await fetch(`${relay.url}/v1/callbacks/${thread.thread_id}`, {
      method: "POST",
      headers: {
        authorization: "Bearer wrong-token",
        "content-type": "application/json",
      },
      body: JSON.stringify({ type: "reply", text: "nope" }),
    });
    expect(response.status).toBe(401);
  });
});
