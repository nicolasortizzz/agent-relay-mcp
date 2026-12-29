import { describe, expect, it } from "vitest";
import { BlobStore, type BlobClient, type BlobObject } from "../src/store/blob.js";

class MemoryBlobClient implements BlobClient {
  readonly objects = new Map<string, unknown>();

  async putJson(pathname: string, value: unknown): Promise<void> {
    this.objects.set(pathname, structuredClone(value));
  }

  async getJson<T>(pathname: string): Promise<T | undefined> {
    const value = this.objects.get(pathname);
    return value === undefined ? undefined : (structuredClone(value) as T);
  }

  async delete(pathname: string): Promise<void> {
    this.objects.delete(pathname);
  }

  async list(prefix: string): Promise<BlobObject[]> {
    return [...this.objects.keys()]
      .filter((pathname) => pathname.startsWith(prefix))
      .map((pathname) => ({ pathname, uploadedAt: new Date() }));
  }
}

describe("blob store", () => {
  it("stores threads, lists newest first, and expires idempotency keys", async () => {
    const client = new MemoryBlobClient();
    const store = new BlobStore(client, 60, 60);
    const older = new Date(Date.now() - 5_000).toISOString();
    const newer = new Date().toISOString();

    await store.createThread({
      id: "thr_old",
      status: "done",
      title: "old",
      createdAt: older,
      updatedAt: older,
      cursor: 1,
      messages: [],
    });
    await store.createThread({
      id: "thr_new",
      status: "pending",
      title: "new",
      createdAt: newer,
      updatedAt: newer,
      cursor: 1,
      messages: [
        {
          id: "msg_1",
          threadId: "thr_new",
          role: "client",
          kind: "request",
          body: "hello",
          createdAt: newer,
          seq: 1,
        },
      ],
    });

    const listed = await store.listThreads();
    expect(listed.map((thread) => thread.id)).toEqual(["thr_new", "thr_old"]);

    const updated = await store.appendMessage(
      "thr_new",
      {
        id: "msg_2",
        threadId: "thr_new",
        role: "agent",
        kind: "reply",
        body: "done",
        createdAt: new Date().toISOString(),
      },
      "done",
    );
    expect(updated.status).toBe("done");
    expect(updated.messages).toHaveLength(2);

    await store.setIdempotency("client:req-1", "thr_new", 60);
    expect(await store.getIdempotency("client:req-1")).toBe("thr_new");
    expect(client.objects.has("relay/idem/client%3Areq-1.json")).toBe(true);

    expect(await store.hitRateLimit("client", 1, 60)).toBe(true);
    expect(await store.hitRateLimit("client", 1, 60)).toBe(false);
  });

  it("deletes a thread whose TTL has elapsed", async () => {
    const client = new MemoryBlobClient();
    const store = new BlobStore(client, 1, 60);
    const stale = new Date(Date.now() - 5_000).toISOString();
    await store.createThread({
      id: "thr_stale",
      status: "done",
      title: "stale",
      createdAt: stale,
      updatedAt: stale,
      cursor: 1,
      messages: [],
    });
    expect(await store.getThread("thr_stale")).toBeUndefined();
    expect(client.objects.has("relay/threads/thr_stale.json")).toBe(false);
  });
});
