import { createServer } from "node:http";
import { afterEach, describe, expect, it } from "vitest";
import { UpstashStore } from "../src/store/upstash.js";

const cleanups: Array<() => Promise<void>> = [];

afterEach(async () => {
  while (cleanups.length) {
    const close = cleanups.pop();
    if (close) await close();
  }
});

async function startFakeUpstash() {
  const data = new Map<string, string>();
  const zsets = new Map<string, Map<string, number>>();
  const server = createServer((req, res) => {
    void (async () => {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      const args = JSON.parse(Buffer.concat(chunks).toString("utf8")) as Array<string | number>;
      const command = String(args[0]).toUpperCase();
      let result: unknown = null;
      if (command === "SET") {
        data.set(String(args[1]), String(args[2]));
        result = "OK";
      } else if (command === "GET") {
        result = data.get(String(args[1])) ?? null;
      } else if (command === "DEL") {
        data.delete(String(args[1]));
        result = 1;
      } else if (command === "ZADD") {
        const key = String(args[1]);
        const set = zsets.get(key) ?? new Map<string, number>();
        set.set(String(args[3]), Number(args[2]));
        zsets.set(key, set);
        result = 1;
      } else if (command === "ZREVRANGE") {
        const set = zsets.get(String(args[1])) ?? new Map<string, number>();
        result = [...set.entries()].sort((a, b) => b[1] - a[1]).map(([id]) => id);
      } else if (command === "ZREM") {
        zsets.get(String(args[1]))?.delete(String(args[2]));
        result = 1;
      } else if (command === "INCR") {
        const next = Number(data.get(String(args[1])) ?? "0") + 1;
        data.set(String(args[1]), String(next));
        result = next;
      } else if (command === "EXPIRE") {
        result = 1;
      }
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ result }));
    })();
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("no port");
  cleanups.push(
    () =>
      new Promise((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      }),
  );
  return `http://127.0.0.1:${address.port}`;
}

describe("upstash store", () => {
  it("stores a thread, idempotency key, and rate-limit counter", async () => {
    const url = await startFakeUpstash();
    const store = new UpstashStore(url, "upstash-token", 60);
    const now = new Date().toISOString();
    await store.createThread({
      id: "thr_u",
      status: "pending",
      title: "hello",
      createdAt: now,
      updatedAt: now,
      cursor: 1,
      messages: [
        {
          id: "msg_u",
          threadId: "thr_u",
          role: "client",
          kind: "request",
          body: "hello",
          createdAt: now,
          seq: 1,
        },
      ],
    });
    await store.appendMessage(
      "thr_u",
      {
        id: "msg_u2",
        threadId: "thr_u",
        role: "agent",
        kind: "reply",
        body: "done",
        createdAt: new Date().toISOString(),
      },
      "done",
    );
    const thread = await store.getThread("thr_u");
    expect(thread?.status).toBe("done");
    await store.setIdempotency("abc", "thr_u", 60);
    expect(await store.getIdempotency("abc")).toBe("thr_u");
    expect(await store.hitRateLimit("client", 1, 60)).toBe(true);
    expect(await store.hitRateLimit("client", 1, 60)).toBe(false);
  });
});
