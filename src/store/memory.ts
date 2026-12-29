import type { RelayMessage, RelayThread, ThreadStatus, ThreadSummary } from "../types.js";
import type { RelayStore } from "./types.js";

interface ExpiringValue {
  value: string;
  expiresAt: number;
}

export class MemoryStore implements RelayStore {
  private readonly threads = new Map<string, RelayThread>();
  private readonly idempotency = new Map<string, ExpiringValue>();
  private readonly rate = new Map<string, number[]>();

  async createThread(thread: RelayThread): Promise<void> {
    this.threads.set(thread.id, structuredClone(thread));
  }

  async getThread(id: string): Promise<RelayThread | undefined> {
    const thread = this.threads.get(id);
    return thread ? structuredClone(thread) : undefined;
  }

  async listThreads(limit = 50): Promise<ThreadSummary[]> {
    return [...this.threads.values()]
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .slice(0, limit)
      .map(({ messages: _messages, lastError: _lastError, ...summary }) => summary);
  }

  async appendMessage(
    threadId: string,
    message: Omit<RelayMessage, "seq">,
    status: ThreadStatus,
    lastError?: string,
  ): Promise<RelayThread> {
    const thread = this.threads.get(threadId);
    if (!thread) {
      throw new Error(`Unknown thread ${threadId}`);
    }
    const seq = thread.cursor + 1;
    thread.messages.push({ ...message, seq });
    thread.cursor = seq;
    thread.status = status;
    thread.updatedAt = message.createdAt;
    if (lastError) thread.lastError = lastError;
    else if (status !== "failed") delete thread.lastError;
    return structuredClone(thread);
  }

  async deleteThread(id: string): Promise<void> {
    this.threads.delete(id);
  }

  async getIdempotency(key: string): Promise<string | undefined> {
    const entry = this.idempotency.get(key);
    if (!entry) return undefined;
    if (entry.expiresAt <= Date.now()) {
      this.idempotency.delete(key);
      return undefined;
    }
    return entry.value;
  }

  async setIdempotency(key: string, threadId: string, ttlSeconds: number): Promise<void> {
    this.idempotency.set(key, { value: threadId, expiresAt: Date.now() + ttlSeconds * 1000 });
  }

  async hitRateLimit(key: string, limit: number, windowSeconds: number): Promise<boolean> {
    const now = Date.now();
    const windowMs = windowSeconds * 1000;
    const recent = (this.rate.get(key) ?? []).filter((stamp) => now - stamp < windowMs);
    if (recent.length >= limit) {
      this.rate.set(key, recent);
      return false;
    }
    recent.push(now);
    this.rate.set(key, recent);
    return true;
  }
}
