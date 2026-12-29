import type { RelayConfig } from "../config.js";
import { bearerToken, safeEqual, signBody } from "../crypto.js";
import type { CallbackPayload } from "../types.js";
import { publicThread, RelayError, type RelayService } from "./service.js";

export function createRelayApp(service: RelayService, config: RelayConfig) {
  return {
    async fetch(request: Request): Promise<Response> {
      try {
        return await route(request, service, config);
      } catch (error) {
        if (error instanceof RelayError) {
          return json({ error: error.message }, error.status);
        }
        const message = error instanceof Error ? error.message : "Internal error";
        return json({ error: message }, 500);
      }
    },
  };
}

async function route(request: Request, service: RelayService, config: RelayConfig): Promise<Response> {
  const url = new URL(request.url);

  if (request.method === "GET" && url.pathname === "/health") {
    return json({ ok: true, service: "agent-relay-mcp" });
  }

  if (request.method === "GET" && url.pathname === "/") {
    return new Response(landingPage(), {
      headers: { "content-type": "text/html; charset=utf-8" },
    });
  }

  const callbackMatch = /^\/v1\/callbacks\/([^/]+)$/.exec(url.pathname);
  if (callbackMatch && request.method === "POST") {
    return handleCallback(request, service, config, decodeURIComponent(callbackMatch[1] ?? ""));
  }

  if (url.pathname.startsWith("/v1/")) {
    requireClient(request, config);
    const clientKey = bearerToken(request.headers.get("authorization")) ?? "anonymous";
    if (!(await service.allowClient(clientKey))) {
      return json({ error: "Rate limit exceeded" }, 429);
    }
  }

  if (request.method === "POST" && url.pathname === "/v1/threads") {
    const body = await readJson(request, config.requestMaxBytes);
    const message = typeof body.message === "string" ? body.message : "";
    const threadId = typeof body.thread_id === "string" ? body.thread_id : undefined;
    const requestId = typeof body.request_id === "string" ? body.request_id : undefined;
    const thread = await service.createRequest({ message, threadId, requestId });
    return json(publicThread(thread), 201);
  }

  if (request.method === "GET" && url.pathname === "/v1/threads") {
    return json({ threads: await service.listThreads() });
  }

  const threadMatch = /^\/v1\/threads\/([^/]+)$/.exec(url.pathname);
  if (threadMatch && request.method === "GET") {
    const thread = await service.getThread(decodeURIComponent(threadMatch[1] ?? ""));
    return json(publicThread(thread));
  }

  const waitMatch = /^\/v1\/threads\/([^/]+)\/wait$/.exec(url.pathname);
  if (waitMatch && request.method === "GET") {
    const threadId = decodeURIComponent(waitMatch[1] ?? "");
    const afterParam = url.searchParams.get("after");
    const current = await service.getThread(threadId);
    // No `after` means wait until the thread is done or failed.
    // `after` means return as soon as a newer message arrives.
    const after =
      afterParam === null
        ? Number.MAX_SAFE_INTEGER
        : Number.isFinite(Number(afterParam))
          ? Number(afterParam)
          : current.cursor;
    const timeoutMs = Number(url.searchParams.get("timeout_ms") ?? "20000");
    const thread = await service.waitForUpdate(threadId, after, timeoutMs);
    return json(publicThread(thread));
  }

  return json({ error: "Not found" }, 404);
}

async function handleCallback(
  request: Request,
  service: RelayService,
  config: RelayConfig,
  threadId: string,
): Promise<Response> {
  if (!(await service.allowCallback(threadId))) {
    return json({ error: "Rate limit exceeded" }, 429);
  }

  const token = bearerToken(request.headers.get("authorization"));
  const expected = service.callbackToken(threadId);
  if (!token || !safeEqual(token, expected)) {
    return json({ error: "Invalid callback token" }, 401);
  }

  const raw = await readRaw(request, config.callbackMaxBytes);
  const timestamp = request.headers.get("x-relay-timestamp");
  const signature = request.headers.get("x-relay-signature");
  if (timestamp || signature) {
    if (!timestamp || !signature) {
      return json({ error: "Both X-Relay-Timestamp and X-Relay-Signature are required together" }, 401);
    }
    const age = Math.abs(Date.now() - Number(timestamp));
    if (!Number.isFinite(age) || age > 5 * 60_000) {
      return json({ error: "Callback timestamp is outside the allowed window" }, 401);
    }
    const expectedSig = signBody(expected, timestamp, raw);
    if (!safeEqual(signature, expectedSig)) {
      return json({ error: "Invalid callback signature" }, 401);
    }
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch {
    return json({ error: "Callback body must be JSON" }, 400);
  }
  const payload = parseCallback(parsed);
  const thread = await service.receiveCallback(threadId, payload);
  const publicView = publicThread(thread);
  return json({
    ok: true,
    thread_id: thread.id,
    status: publicView.status,
    cursor: thread.cursor,
  });
}

function parseCallback(value: unknown): CallbackPayload {
  if (!value || typeof value !== "object") {
    throw new RelayError("Callback body must be an object", 400);
  }
  const record = value as Record<string, unknown>;
  const type = record.type;
  const text = record.text;
  if (type !== "progress" && type !== "reply" && type !== "error") {
    throw new RelayError("type must be progress, reply, or error", 400);
  }
  if (typeof text !== "string") {
    throw new RelayError("text must be a string", 400);
  }
  return { type, text };
}

function requireClient(request: Request, config: RelayConfig): void {
  const token = bearerToken(request.headers.get("authorization"));
  if (!token || !safeEqual(token, config.clientToken)) {
    throw new RelayError("Invalid client token", 401);
  }
}

async function readJson(request: Request, maxBytes: number): Promise<Record<string, unknown>> {
  const raw = await readRaw(request, maxBytes);
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object") throw new Error("not an object");
    return parsed as Record<string, unknown>;
  } catch {
    throw new RelayError("Body must be a JSON object", 400);
  }
}

async function readRaw(request: Request, maxBytes: number): Promise<string> {
  const raw = await request.text();
  if (Buffer.byteLength(raw, "utf8") > maxBytes) {
    throw new RelayError("Body is too large", 413);
  }
  return raw;
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });
}

function landingPage(): string {
  return `<!doctype html>
<html lang="en">
  <head><meta charset="utf-8"><title>agent-relay-mcp</title></head>
  <body>
    <h1>agent-relay-mcp</h1>
    <p>Relay is running. MCP clients use <code>/mcp</code>. Grok Bot posts replies to <code>/v1/callbacks/:threadId</code>.</p>
    <p>See the README for Codex, ChatGPT, and routine setup.</p>
  </body>
</html>`;
}
