import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { SqliteStore } from "../src/store/sqlite.js";

describe("sqlite store", () => {
  it("persists a thread and a reply", async () => {
    const dir = mkdtempSync(join(tmpdir(), "agent-relay-"));
    const store = new SqliteStore(join(dir, "relay.sqlite"));
    const now = new Date().toISOString();
    await store.createThread({
      id: "thr_1",
      status: "pending",
      title: "hello",
      createdAt: now,
      updatedAt: now,
      cursor: 1,
      messages: [
        {
          id: "msg_1",
          threadId: "thr_1",
          role: "client",
          kind: "request",
          body: "hello",
          createdAt: now,
          seq: 1,
        },
      ],
    });
    await store.appendMessage(
      "thr_1",
      {
        id: "msg_2",
        threadId: "thr_1",
        role: "agent",
        kind: "reply",
        body: "done",
        createdAt: new Date().toISOString(),
      },
      "done",
    );
    const thread = await store.getThread("thr_1");
    expect(thread?.status).toBe("done");
    expect(thread?.messages).toHaveLength(2);
    await store.close();
  });
});
