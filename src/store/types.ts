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
  close?(): Promise<void>;
}
