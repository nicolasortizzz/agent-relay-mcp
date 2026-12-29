import type { AgentAdapter } from "../adapters/types.js";
import type { RelayConfig } from "../config.js";
import { threadCallbackToken } from "../crypto.js";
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

  async createRequest(message: string, threadId?: string): Promise<RelayThread> {
    const text = message.trim();
    if (!text) throw new RelayError("message is required", 400);
    if (text.length > 16_000) throw new RelayError("message is too long", 400);

    const now = new Date().toISOString();
    let thread: RelayThread;

    if (threadId) {
      const existing = await this.store.getThread(threadId);
      if (!existing) throw new RelayError("Unknown thread", 404);
      thread = await this.store.appendMessage(
        threadId,
        {
          id: newId("msg"),
          threadId,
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
    const thread = await this.store.getThread(threadId);
    if (!thread) throw new RelayError("Unknown thread", 404);
    return thread;
  }

  async listThreads(): Promise<ReturnType<RelayStore["listThreads"]>> {
    return this.store.listThreads();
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

    const status: ThreadStatus =
      payload.type === "reply" ? "done" : payload.type === "error" ? "failed" : "working";

    // A late progress update must not reopen a finished thread.
    const nextStatus = thread.status === "done" || thread.status === "failed" ? thread.status : status;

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
      nextStatus,
      payload.type === "error" ? text : undefined,
    );
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function publicThread(thread: RelayThread) {
  return {
    thread_id: thread.id,
    status: thread.status,
    title: thread.title,
    cursor: thread.cursor,
    created_at: thread.createdAt,
    updated_at: thread.updatedAt,
    last_error: thread.lastError,
    messages: thread.messages.map((message) => ({
      id: message.id,
      role: message.role,
      kind: message.kind,
      body: message.body,
      created_at: message.createdAt,
      seq: message.seq,
    })),
    latest_reply: [...thread.messages].reverse().find((message) => message.kind === "reply")?.body,
  };
}
