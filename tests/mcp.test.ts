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
      "send_followup",
    ]);

    const result = await client.callTool({
      name: "ask_grokbot",
      arguments: { message: "Check the deploy", wait_seconds: 5 },
    });
    const text = result.content?.find((item) => item.type === "text");
    expect(text && "text" in text ? text.text : "").toContain("Check the deploy");

    await client.close();
  });
});
