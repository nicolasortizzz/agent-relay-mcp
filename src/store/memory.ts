import type { RelayMessage, RelayThread, ThreadStatus, ThreadSummary } from "../types.js";
import type { RelayStore } from "./types.js";

export class MemoryStore implements RelayStore {
  private readonly threads = new Map<string, RelayThread>();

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
}
