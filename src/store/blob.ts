import { del, get, list, put } from "@vercel/blob";
import type { RelayMessage, RelayThread, ThreadStatus, ThreadSummary } from "../types.js";
import { RateLimiter } from "../rate-limit.js";
import type { RelayStore } from "./types.js";

export interface BlobObject {
  pathname: string;
  uploadedAt: Date | string;
}

export interface BlobListPage {
  blobs: BlobObject[];
  cursor?: string;
  hasMore: boolean;
}

export interface BlobClient {
  putJson(pathname: string, value: unknown): Promise<void>;
  getJson<T>(pathname: string): Promise<T | undefined>;
  delete(pathname: string): Promise<void>;
  list(prefix: string): Promise<BlobObject[]>;
}

interface IdempotencyRecord {
  threadId: string;
  expiresAt: number;
}

export function createVercelBlobClient(token = process.env.BLOB_READ_WRITE_TOKEN): BlobClient {
  const auth = token ? { token } : {};
  return {
    async putJson(pathname, value) {
      await put(pathname, JSON.stringify(value), {
        access: "private",
        addRandomSuffix: false,
        allowOverwrite: true,
        contentType: "application/json",
        ...auth,
      });
    },
    async getJson<T>(pathname: string) {
      const result = await get(pathname, { access: "private", useCache: false, ...auth });
      if (!result || result.statusCode !== 200 || !result.stream) return undefined;
      const text = await new Response(result.stream).text();
      return JSON.parse(text) as T;
    },
    async delete(pathname) {
      await del(pathname, auth);
    },
    async list(prefix) {
      const blobs: BlobObject[] = [];
      let cursor: string | undefined;
      do {
        const page = await list({ prefix, cursor, ...auth });
        blobs.push(...page.blobs);
        cursor = page.hasMore ? page.cursor : undefined;
      } while (cursor);
      return blobs;
    },
  };
}

export class BlobStore implements RelayStore {
  private readonly limiters = new Map<string, RateLimiter>();

  constructor(
    private readonly client: BlobClient,
    private readonly ttlSeconds: number,
    _rateLimitPerMinute: number,
  ) {}

  private threadPath(id: string): string {
    return `relay/threads/${id}.json`;
  }

  private idemPath(key: string): string {
    return `relay/idem/${encodeURIComponent(key)}.json`;
  }

  async createThread(thread: RelayThread): Promise<void> {
    await this.client.putJson(this.threadPath(thread.id), thread);
  }

  async getThread(id: string): Promise<RelayThread | undefined> {
    const thread = await this.client.getJson<RelayThread>(this.threadPath(id));
    if (!thread) return undefined;
    const ageMs = Date.now() - Date.parse(thread.updatedAt);
    if (Number.isFinite(ageMs) && ageMs > this.ttlSeconds * 1000) {
      await this.deleteThread(id);
      return undefined;
    }
    return thread;
  }

  async listThreads(limit = 50): Promise<ThreadSummary[]> {
    const blobs = await this.client.list("relay/threads/");
    const threads: RelayThread[] = [];
    for (const blob of blobs) {
      const id = blob.pathname.slice("relay/threads/".length).replace(/\.json$/, "");
      if (!id) continue;
      const thread = await this.getThread(id);
      if (thread) threads.push(thread);
    }
    return threads
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .slice(0, limit)
      .map((thread) => ({
        id: thread.id,
        status: thread.status,
        title: thread.title,
        createdAt: thread.createdAt,
        updatedAt: thread.updatedAt,
        cursor: thread.cursor,
      }));
  }

  async appendMessage(
    threadId: string,
    message: Omit<RelayMessage, "seq">,
    status: ThreadStatus,
    lastError?: string,
  ): Promise<RelayThread> {
    let lastErrorMessage = `Unknown thread ${threadId}`;
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const thread = await this.getThread(threadId);
      if (!thread) throw new Error(`Unknown thread ${threadId}`);
      const seq = thread.cursor + 1;
      thread.messages.push({ ...message, seq });
      thread.cursor = seq;
      thread.status = status;
      thread.updatedAt = message.createdAt;
      if (lastError) thread.lastError = lastError;
      else if (status !== "failed") delete thread.lastError;
      await this.client.putJson(this.threadPath(threadId), thread);

      const verified = await this.getThread(threadId);
      if (verified?.messages.some((item) => item.id === message.id)) {
        return verified;
      }
      lastErrorMessage = `Blob write for ${threadId} was overwritten before it could be read back.`;
      await sleep(50 * (attempt + 1));
    }
    throw new Error(lastErrorMessage);
  }

  async deleteThread(id: string): Promise<void> {
    await this.client.delete(this.threadPath(id));
  }

  async getIdempotency(key: string): Promise<string | undefined> {
    const record = await this.client.getJson<IdempotencyRecord>(this.idemPath(key));
    if (!record) return undefined;
    if (record.expiresAt <= Date.now()) {
      await this.client.delete(this.idemPath(key));
      return undefined;
    }
    return record.threadId || undefined;
  }

  async setIdempotency(key: string, threadId: string, ttlSeconds: number): Promise<void> {
    await this.client.putJson(this.idemPath(key), {
      threadId,
      expiresAt: Date.now() + ttlSeconds * 1000,
    } satisfies IdempotencyRecord);
  }

  async hitRateLimit(key: string, limit: number, windowSeconds: number): Promise<boolean> {
    // Blob has no atomic counter. Rate limiting is best-effort and local to this instance.
    const limiterKey = `${limit}:${windowSeconds}`;
    const limiter = this.limiters.get(limiterKey) ?? new RateLimiter(limit, windowSeconds * 1000);
    this.limiters.set(limiterKey, limiter);
    return limiter.allow(key);
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
