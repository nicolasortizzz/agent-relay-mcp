import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { RelayClient, type PublicThread } from "./relay-client.js";

export interface McpRelayOptions {
  relayUrl: string;
  clientToken: string;
  fetchImpl?: typeof fetch;
}

export function createRelayMcpServer(options: McpRelayOptions): McpServer {
  const client = new RelayClient(options);
  const server = new McpServer(
    { name: "agent-relay-mcp", version: "0.1.0" },
    {
      instructions:
        "Use ask_grokbot to hand work to Grok Bot. If the reply is still pending, call get_reply with the thread_id. Use send_followup to continue the same thread. Grok Bot runs can take several minutes.",
    },
  );

  server.registerTool(
    "ask_grokbot",
    {
      title: "Ask Grok Bot",
      description:
        "Send a request to Grok Bot through the relay. Optionally continue an existing thread. Waits up to wait_seconds for a reply, then returns the thread status so you can poll with get_reply.",
      inputSchema: z.object({
        message: z.string().min(1).describe("What Grok Bot should do."),
        thread_id: z.string().optional().describe("Existing thread to continue. Omit to start a new thread."),
        wait_seconds: z
          .number()
          .int()
          .min(0)
          .max(50)
          .optional()
          .describe("Seconds to wait for a reply. Default 20. Grok Bot may need longer; then call get_reply."),
      }),
      annotations: { readOnlyHint: false, openWorldHint: true, destructiveHint: false },
    },
    async ({ message, thread_id, wait_seconds }) => {
      const created = await client.create(message, thread_id);
      const waited = await waitForReply(client, created, wait_seconds ?? 20);
      return toolResult(waited);
    },
  );

  server.registerTool(
    "get_reply",
    {
      title: "Get Grok Bot reply",
      description: "Read the current status and messages for a relay thread. Waits briefly if the reply is not ready yet.",
      inputSchema: z.object({
        thread_id: z.string().min(1),
        wait_seconds: z.number().int().min(0).max(50).optional(),
      }),
      annotations: { readOnlyHint: true, openWorldHint: false, destructiveHint: false },
    },
    async ({ thread_id, wait_seconds }) => {
      const current = await client.get(thread_id);
      const waited = await waitForReply(client, current, wait_seconds ?? 15);
      return toolResult(waited);
    },
  );

  server.registerTool(
    "list_threads",
    {
      title: "List relay threads",
      description: "List recent relay threads and their status.",
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true, openWorldHint: false, destructiveHint: false },
    },
    async () => {
      const listed = await client.list();
      return {
        content: [{ type: "text", text: JSON.stringify(listed, null, 2) }],
        structuredContent: listed,
      };
    },
  );

  server.registerTool(
    "send_followup",
    {
      title: "Send follow-up to Grok Bot",
      description: "Send another message on an existing thread and optionally wait for the next reply.",
      inputSchema: z.object({
        thread_id: z.string().min(1),
        message: z.string().min(1),
        wait_seconds: z.number().int().min(0).max(50).optional(),
      }),
      annotations: { readOnlyHint: false, openWorldHint: true, destructiveHint: false },
    },
    async ({ thread_id, message, wait_seconds }) => {
      const created = await client.create(message, thread_id);
      const waited = await waitForReply(client, created, wait_seconds ?? 20);
      return toolResult(waited);
    },
  );

  return server;
}

async function waitForReply(client: RelayClient, thread: PublicThread, waitSeconds: number): Promise<PublicThread> {
  if (waitSeconds <= 0 || thread.status === "done" || thread.status === "failed") {
    return thread;
  }
  return client.wait(thread.thread_id, waitSeconds * 1000);
}

function toolResult(thread: PublicThread) {
  const summary = {
    thread_id: thread.thread_id,
    status: thread.status,
    latest_reply: thread.latest_reply ?? null,
    last_error: thread.last_error ?? null,
    messages: thread.messages,
  };
  const text =
    thread.status === "done" && thread.latest_reply
      ? thread.latest_reply
      : thread.status === "failed"
        ? `Grok Bot thread ${thread.thread_id} failed: ${thread.last_error ?? "unknown error"}`
        : `Grok Bot is still working on thread ${thread.thread_id}. Call get_reply with this thread_id.`;
  return {
    content: [{ type: "text" as const, text }],
    structuredContent: summary,
  };
}
