import type { RelayMessage, RelayThread, ThreadStatus, ThreadSummary } from "../types.js";

export interface RelayStore {
  createThread(thread: RelayThread): Promise<void>;
  getThread(id: string): Promise<RelayThread | undefined>;
  listThreads(limit?: number): Promise<ThreadSummary[]>;
  appendMessage(
    threadId: string,
    message: Omit<RelayMessage, "seq">,
    status: ThreadStatus,
    lastError?: string,
  ): Promise<RelayThread>;
  deleteThread(id: string): Promise<void>;
  getIdempotency(key: string): Promise<string | undefined>;
  setIdempotency(key: string, threadId: string, ttlSeconds: number): Promise<void>;
  hitRateLimit(key: string, limit: number, windowSeconds: number): Promise<boolean>;
  close?(): Promise<void>;
}
