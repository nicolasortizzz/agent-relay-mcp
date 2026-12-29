import type { AgentAdapter } from "../adapters/types.js";
import type { RelayConfig } from "../config.js";
import { hashRequestId, threadCallbackToken } from "../crypto.js";
import { newId } from "../ids.js";
import type { RelayStore } from "../store/types.js";
import type { CallbackPayload, RelayThread, ThreadStatus } from "../types.js";

export class RelayError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export interface CreateRequestInput {
  message: string;
  threadId?: string;
  requestId?: string;
}

export class RelayService {
  constructor(
    private readonly store: RelayStore,
    private readonly adapter: AgentAdapter,
    private readonly config: RelayConfig,
  ) {}

  callbackToken(threadId: string): string {
    return threadCallbackToken(this.config.signingSecret, threadId);
  }

  callbackUrl(threadId: string): string {
    return `${this.config.publicUrl}/v1/callbacks/${threadId}`;
  }

  async createRequest(input: CreateRequestInput | string, threadId?: string): Promise<RelayThread> {
    const normalized: CreateRequestInput =
      typeof input === "string" ? { message: input, threadId } : input;
    const text = normalized.message.trim();
    if (!text) throw new RelayError("message is required", 400);
    if (text.length > 16_000) throw new RelayError("message is too long", 400);

    const idempotencyKey = this.idempotencyKey(normalized, text);
    const existingId = await this.store.getIdempotency(idempotencyKey);
    if (existingId) {
      const existing = await this.readThread(existingId);
      if (existing) return existing;
    }

    const now = new Date().toISOString();
    let thread: RelayThread;

    if (normalized.threadId) {
      const existing = await this.readThread(normalized.threadId);
      if (!existing) throw new RelayError("Unknown thread", 404);
      thread = await this.store.appendMessage(
        normalized.threadId,
        {
          id: newId("msg"),
          threadId: normalized.threadId,
          role: "client",
          kind: "followup",
          body: text,
          createdAt: now,
        },
        "pending",
      );
    } else {
      const id = newId("thr");
      const request = {
        id: newId("msg"),
        threadId: id,
        role: "client" as const,
        kind: "request" as const,
        body: text,
        createdAt: now,
        seq: 1,
      };
      thread = {
        id,
        status: "pending",
        title: text.slice(0, 80),
        createdAt: now,
        updatedAt: now,
        cursor: 1,
        messages: [request],
      };
      await this.store.createThread(thread);
    }

    await this.store.setIdempotency(idempotencyKey, thread.id, this.config.idempotencyTtlSeconds);

    const latest = thread.messages.at(-1);
    if (!latest) throw new RelayError("Thread has no messages", 500);

    const result = await this.adapter.send({
      threadId: thread.id,
      messageId: latest.id,
      kind: latest.kind === "followup" ? "followup" : "request",
      message: text,
      callbackUrl: this.callbackUrl(thread.id),
      callbackToken: this.callbackToken(thread.id),
      history: thread.messages.map((item) => ({ role: item.role, kind: item.kind, body: item.body })),
    });

    if (!result.accepted) {
      await this.store.setIdempotency(idempotencyKey, "", 1);
      return this.store.appendMessage(
        thread.id,
        {
          id: newId("msg"),
          threadId: thread.id,
          role: "system",
          kind: "error",
          body: result.detail ?? "The agent adapter rejected the request.",
          createdAt: new Date().toISOString(),
        },
        "failed",
        result.detail,
      );
    }

    return this.store.appendMessage(
      thread.id,
      {
        id: newId("msg"),
        threadId: thread.id,
        role: "system",
        kind: "progress",
        body: result.runId
          ? `Grok Bot accepted the request and started run ${result.runId}.`
          : "Grok Bot accepted the request and started a run.",
        createdAt: new Date().toISOString(),
      },
      "working",
    );
  }

  async getThread(threadId: string): Promise<RelayThread> {
    const thread = await this.readThread(threadId);
    if (!thread) throw new RelayError("Unknown thread", 404);
    return thread;
  }

  async listThreads(): Promise<ReturnType<RelayStore["listThreads"]>> {
    const summaries = await this.store.listThreads();
    const live = [];
    for (const summary of summaries) {
      const thread = await this.readThread(summary.id);
      if (thread) live.push(summary);
    }
    return live;
  }

  async waitForUpdate(threadId: string, after: number, timeoutMs: number): Promise<RelayThread> {
    const deadline = Date.now() + Math.max(0, Math.min(timeoutMs, this.config.maxWaitMs));
    while (true) {
      const thread = await this.getThread(threadId);
      const settled = thread.status === "done" || thread.status === "failed";
      if (settled || thread.cursor > after || Date.now() >= deadline) {
        return thread;
      }
      await sleep(250);
    }
  }

  async receiveCallback(threadId: string, payload: CallbackPayload): Promise<RelayThread> {
    const thread = await this.getThread(threadId);
    const text = payload.text.trim();
    if (!text) throw new RelayError("text is required", 400);

    const duplicate = [...thread.messages]
      .reverse()
      .find((message) => message.role === "agent" && message.kind === payload.type && message.body === text);
    if (duplicate) return thread;

    const terminal = thread.status === "done" || thread.status === "failed";
    if (terminal && payload.type === "progress") {
      return thread;
    }
    if (terminal && payload.type === "reply" && thread.status === "done") {
      return thread;
    }

    const status: ThreadStatus =
      payload.type === "reply" ? "done" : payload.type === "error" ? "failed" : "working";

    return this.store.appendMessage(
      threadId,
      {
        id: newId("msg"),
        threadId,
        role: "agent",
        kind: payload.type,
        body: text,
        createdAt: new Date().toISOString(),
      },
      status,
      payload.type === "error" ? text : undefined,
    );
  }

  async allowClient(key: string): Promise<boolean> {
    return this.store.hitRateLimit(`client:${key}`, this.config.rateLimitPerMinute, 60);
  }

  async allowCallback(threadId: string): Promise<boolean> {
    return this.store.hitRateLimit(`callback:${threadId}`, 30, 60);
  }

  private idempotencyKey(input: CreateRequestInput, text: string): string {
    if (input.requestId?.trim()) return `client:${input.requestId.trim()}`;
    return `hash:${hashRequestId(`${input.threadId ?? "new"}\n${text}`)}`;
  }

  private async readThread(threadId: string): Promise<RelayThread | undefined> {
    const thread = await this.store.getThread(threadId);
    if (!thread) return undefined;
    const ageMs = Date.now() - Date.parse(thread.updatedAt);
    if (Number.isFinite(ageMs) && ageMs > this.config.threadTtlSeconds * 1000) {
      await this.store.deleteThread(threadId);
      return undefined;
    }
    return thread;
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function publicThread(thread: RelayThread) {
  const pending = thread.status === "pending" || thread.status === "working";
  return {
    thread_id: thread.id,
    status: pending ? "pending" : thread.status,
    title: thread.title,
    cursor: thread.cursor,
    created_at: thread.createdAt,
    updated_at: thread.updatedAt,
    last_error: thread.lastError,
    progress: thread.messages.filter((message) => message.kind === "progress").map((message) => message.body),
    messages: thread.messages.map((message) => ({
      id: message.id,
      role: message.role,
      kind: message.kind,
      body: message.body,
      created_at: message.createdAt,
      seq: message.seq,
    })),
    latest_reply: [...thread.messages].reverse().find((message) => message.kind === "reply")?.body,
    next_step: pending
      ? `Call get_reply with thread_id ${thread.id}. / Llama a get_reply con ese thread_id.`
      : undefined,
  };
}
