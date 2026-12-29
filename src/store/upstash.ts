import type { RelayMessage, RelayThread, ThreadStatus, ThreadSummary } from "../types.js";
import type { RelayStore } from "./types.js";

interface UpstashResponse<T> {
  result: T;
}

/**
 * Durable store over the Upstash Redis REST API.
 * Works from Node, Vercel, and Cloudflare Workers.
 */
export class UpstashStore implements RelayStore {
  constructor(
    private readonly url: string,
    private readonly token: string,
  ) {
    if (!url || !token) {
      throw new Error("UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN are required for STORE=upstash.");
    }
  }

  private async command<T>(args: Array<string | number>): Promise<T> {
    const response = await fetch(this.url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(args),
    });
    if (!response.ok) {
      throw new Error(`Upstash request failed with HTTP ${response.status}`);
    }
    const payload = (await response.json()) as UpstashResponse<T>;
    return payload.result;
  }

  private threadKey(id: string): string {
    return `agent-relay:thread:${id}`;
  }

  async createThread(thread: RelayThread): Promise<void> {
    await this.command(["SET", this.threadKey(thread.id), JSON.stringify(thread)]);
    await this.command(["ZADD", "agent-relay:threads", Date.parse(thread.updatedAt), thread.id]);
  }

  async getThread(id: string): Promise<RelayThread | undefined> {
    const raw = await this.command<string | null>(["GET", this.threadKey(id)]);
    if (!raw) return undefined;
    return JSON.parse(raw) as RelayThread;
  }

  async listThreads(limit = 50): Promise<ThreadSummary[]> {
    const ids = await this.command<string[]>(["ZREVRANGE", "agent-relay:threads", 0, limit - 1]);
    const summaries: ThreadSummary[] = [];
    for (const id of ids ?? []) {
      const thread = await this.getThread(id);
      if (!thread) continue;
      summaries.push({
        id: thread.id,
        status: thread.status,
        title: thread.title,
        createdAt: thread.createdAt,
        updatedAt: thread.updatedAt,
        cursor: thread.cursor,
      });
    }
    return summaries;
  }

  async appendMessage(
    threadId: string,
    message: Omit<RelayMessage, "seq">,
    status: ThreadStatus,
    lastError?: string,
  ): Promise<RelayThread> {
    const thread = await this.getThread(threadId);
    if (!thread) throw new Error(`Unknown thread ${threadId}`);
    const seq = thread.cursor + 1;
    thread.messages.push({ ...message, seq });
    thread.cursor = seq;
    thread.status = status;
    thread.updatedAt = message.createdAt;
    if (lastError) thread.lastError = lastError;
    else if (status !== "failed") delete thread.lastError;
    await this.command(["SET", this.threadKey(threadId), JSON.stringify(thread)]);
    await this.command(["ZADD", "agent-relay:threads", Date.parse(thread.updatedAt), threadId]);
    return thread;
  }
}
