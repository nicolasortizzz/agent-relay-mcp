import { Client } from "@modelcontextprotocol/client";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { afterEach, describe, expect, it } from "vitest";
import { startFakeGrokBot, startTestRelay } from "./helpers.js";

const cleanups: Array<() => Promise<void>> = [];

afterEach(async () => {
  while (cleanups.length) {
    const close = cleanups.pop();
    if (close) await close();
  }
});

describe("mcp", () => {
  it("lists tools and completes ask_grokbot through Streamable HTTP", async () => {
    const grok = await startFakeGrokBot();
    const relay = await startTestRelay(grok.url, 18784);
    cleanups.push(relay.close, grok.close);

    const client = new Client({ name: "agent-relay-test", version: "0.1.0" });
    const transport = new StreamableHTTPClientTransport(new URL(`${relay.url}/mcp`));
    await client.connect(transport);

    const tools = await client.listTools();
    expect(tools.tools.map((tool) => tool.name).sort()).toEqual([
      "ask_grokbot",
      "get_reply",
      "list_threads",
      "relay_health",
      "send_followup",
    ]);
    const ask = tools.tools.find((tool) => tool.name === "ask_grokbot");
    expect(ask?.description).toContain("Grok Bot");
    expect(ask?.description).toContain("get_reply");

    const result = await client.callTool({
      name: "ask_grokbot",
      arguments: { message: "Check the deploy", wait_seconds: 5 },
    });
    const text = result.content?.find((item) => item.type === "text");
    expect(text && "text" in text ? text.text : "").toContain("Check the deploy");

    await client.close();
  });

  it("returns pending with thread_id when the reply is not ready", async () => {
    const grok = await startFakeGrokBot({ delayMs: 1500 });
    const relay = await startTestRelay(grok.url, 18785);
    cleanups.push(relay.close, grok.close);

    const client = new Client({ name: "agent-relay-test", version: "0.1.0" });
    await client.connect(new StreamableHTTPClientTransport(new URL(`${relay.url}/mcp`)));
    const result = await client.callTool({
      name: "ask_grokbot",
      arguments: { message: "Slow task", wait_seconds: 0, request_id: "slow-1" },
    });
    const structured = result.structuredContent as { thread_id?: string; status?: string; next_step?: string };
    expect(structured.status).toBe("pending");
    expect(structured.thread_id).toBeTruthy();
    expect(structured.next_step).toContain("get_reply");
    await client.close();
  });
});
