import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { RelayClient, type PublicThread } from "./relay-client.js";

export interface McpRelayOptions {
  relayUrl: string;
  clientToken: string;
  fetchImpl?: typeof fetch;
  defaultWaitSeconds?: number;
  maxWaitSeconds?: number;
}

export function createRelayMcpServer(options: McpRelayOptions): McpServer {
  const client = new RelayClient(options);
  const maxWait = options.maxWaitSeconds ?? 45;
  const defaultWait = Math.min(options.defaultWaitSeconds ?? 45, maxWait);
  const server = new McpServer(
    { name: "agent-relay-mcp", version: "0.1.0" },
    {
      instructions:
        "Use ask_grokbot to hand work to Grok Bot. If status is pending, call get_reply with the thread_id. Use send_followup to continue the same thread. / Usa ask_grokbot para pedir trabajo a Grok Bot. Si el estado es pending, llama a get_reply con el thread_id.",
    },
  );

  const waitSchema = z
    .number()
    .int()
    .min(0)
    .max(maxWait)
    .optional()
    .describe(
      `Seconds to wait for a reply. Default ${defaultWait}. If the reply is not ready, status stays pending and you must call get_reply. / Segundos de espera. Si no hay respuesta, el estado queda pending y hay que llamar a get_reply.`,
    );

  server.registerTool(
    "ask_grokbot",
    {
      title: "Ask Grok Bot / Preguntar a Grok Bot",
      description:
        "Send a task to Grok Bot and wait briefly for the reply. Always returns thread_id. If status is pending, call get_reply with that thread_id. Pass request_id to make retries safe. / Envía una tarea a Grok Bot. Devuelve siempre thread_id. Si status es pending, llama a get_reply. Usa request_id para que un reintento no dispare el webhook dos veces.",
      inputSchema: z.object({
        message: z.string().min(1).describe("What Grok Bot should do. / Qué debe hacer Grok Bot."),
        thread_id: z.string().optional().describe("Existing thread to continue. / Hilo existente."),
        request_id: z
          .string()
          .optional()
          .describe("Stable id for this request. Retries with the same id do not fire the webhook again."),
        wait_seconds: waitSchema,
      }),
      annotations: { readOnlyHint: false, openWorldHint: true, destructiveHint: false },
    },
    async ({ message, thread_id, request_id, wait_seconds }) => {
      const created = await client.create(message, thread_id, request_id);
      const waited = await waitForReply(client, created, wait_seconds ?? defaultWait);
      return toolResult(waited);
    },
  );

  server.registerTool(
    "get_reply",
    {
      title: "Get Grok Bot reply / Leer respuesta de Grok Bot",
      description:
        "Read a relay thread. Optional wait_seconds long-polls until the reply arrives or the wait ends. If status is still pending, call get_reply again. / Lee un hilo. wait_seconds espera la respuesta. Si sigue pending, vuelve a llamar a get_reply.",
      inputSchema: z.object({
        thread_id: z.string().min(1).describe("Thread id returned by ask_grokbot. / thread_id devuelto por ask_grokbot."),
        wait_seconds: waitSchema,
      }),
      annotations: { readOnlyHint: true, openWorldHint: false, destructiveHint: false },
    },
    async ({ thread_id, wait_seconds }) => {
      const current = await client.get(thread_id);
      const waited = await waitForReply(client, current, wait_seconds ?? defaultWait);
      return toolResult(waited);
    },
  );

  server.registerTool(
    "list_threads",
    {
      title: "List relay threads / Listar hilos",
      description: "List recent Grok Bot relay threads and their status. / Lista los hilos recientes y su estado.",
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
      title: "Send follow-up / Enviar seguimiento",
      description:
        "Send another message on an existing Grok Bot thread. If status is pending, call get_reply. / Envía otro mensaje en el mismo hilo. Si queda pending, llama a get_reply.",
      inputSchema: z.object({
        thread_id: z.string().min(1),
        message: z.string().min(1),
        request_id: z.string().optional(),
        wait_seconds: waitSchema,
      }),
      annotations: { readOnlyHint: false, openWorldHint: true, destructiveHint: false },
    },
    async ({ thread_id, message, request_id, wait_seconds }) => {
      const created = await client.create(message, thread_id, request_id);
      const waited = await waitForReply(client, created, wait_seconds ?? defaultWait);
      return toolResult(waited);
    },
  );

  server.registerTool(
    "relay_health",
    {
      title: "Relay health / Salud del relay",
      description:
        "Check that the agent relay is reachable. Does not call Grok Bot. / Comprueba que el relay responde. No llama a Grok Bot.",
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true, openWorldHint: false, destructiveHint: false },
    },
    async () => {
      const health = await client.health();
      return {
        content: [{ type: "text", text: health.ok ? "Relay is healthy. / El relay responde." : "Relay health check failed." }],
        structuredContent: health,
      };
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
  const progress = thread.progress ?? thread.messages.filter((message) => message.kind === "progress").map((message) => message.body);
  const summary = {
    thread_id: thread.thread_id,
    status: thread.status === "done" || thread.status === "failed" ? thread.status : "pending",
    latest_reply: thread.latest_reply ?? null,
    last_error: thread.last_error ?? null,
    progress,
    messages: thread.messages,
    next_step:
      thread.status === "done" || thread.status === "failed"
        ? null
        : `Call get_reply with thread_id ${thread.thread_id}. / Llama a get_reply con ese thread_id.`,
  };
  const progressText = progress.length ? `\nProgress / Avance:\n- ${progress.join("\n- ")}` : "";
  const text =
    summary.status === "done" && thread.latest_reply
      ? `${thread.latest_reply}${progressText}`
      : summary.status === "failed"
        ? `Grok Bot thread ${thread.thread_id} failed: ${thread.last_error ?? "unknown error"}${progressText}`
        : `pending thread_id=${thread.thread_id}. Call get_reply with this thread_id. / Estado pending. Llama a get_reply con este thread_id.${progressText}`;
  return {
    content: [{ type: "text" as const, text }],
    structuredContent: summary,
  };
}
