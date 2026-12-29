import type { RelayMessage, RelayThread, ThreadStatus, ThreadSummary } from "../types.js";
import type { RelayStore } from "./types.js";

interface UpstashResponse<T> {
  result: T;
  error?: string;
}

/**
 * Durable store over the Upstash Redis REST API.
 * Works from Node, Vercel, and Cloudflare Workers.
 */
export class UpstashStore implements RelayStore {
  constructor(
    private readonly url: string,
    private readonly token: string,
    private readonly ttlSeconds = 604_800,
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
    if (payload.error) {
      throw new Error(`Upstash error: ${payload.error}`);
    }
    return payload.result;
  }

  private threadKey(id: string): string {
    return `agent-relay:thread:${id}`;
  }

  private async saveThread(thread: RelayThread): Promise<void> {
    await this.command(["SET", this.threadKey(thread.id), JSON.stringify(thread), "EX", this.ttlSeconds]);
    await this.command(["ZADD", "agent-relay:threads", Date.parse(thread.updatedAt), thread.id]);
  }

  async createThread(thread: RelayThread): Promise<void> {
    await this.saveThread(thread);
  }

  async getThread(id: string): Promise<RelayThread | undefined> {
    const raw = await this.command<string | null>(["GET", this.threadKey(id)]);
    if (!raw) return undefined;
    return JSON.parse(raw) as RelayThread;
  }

  async listThreads(limit = 50): Promise<ThreadSummary[]> {
    const ids = (await this.command<string[]>(["ZREVRANGE", "agent-relay:threads", 0, limit - 1])) ?? [];
    const summaries: ThreadSummary[] = [];
    for (const id of ids) {
      const thread = await this.getThread(id);
      if (!thread) {
        await this.command(["ZREM", "agent-relay:threads", id]);
        continue;
      }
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
    await this.saveThread(thread);
    return thread;
  }

  async deleteThread(id: string): Promise<void> {
    await this.command(["DEL", this.threadKey(id)]);
    await this.command(["ZREM", "agent-relay:threads", id]);
  }

  async getIdempotency(key: string): Promise<string | undefined> {
    const value = await this.command<string | null>(["GET", `agent-relay:idem:${key}`]);
    return value ?? undefined;
  }

  async setIdempotency(key: string, threadId: string, ttlSeconds: number): Promise<void> {
    await this.command(["SET", `agent-relay:idem:${key}`, threadId, "EX", ttlSeconds]);
  }

  async hitRateLimit(key: string, limit: number, windowSeconds: number): Promise<boolean> {
    const redisKey = `agent-relay:rate:${key}`;
    const count = await this.command<number>(["INCR", redisKey]);
    if (count === 1) {
      await this.command(["EXPIRE", redisKey, windowSeconds]);
    }
    return count <= limit;
  }
}
