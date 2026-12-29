import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { RelayThread, ThreadSummary } from "../types.js";
import { MemoryStore } from "./memory.js";
import type { RelayStore } from "./types.js";

interface FileShape {
  threads: RelayThread[];
}

/** Durable JSON store for local runs when SQLite is unavailable. */
export class FileStore implements RelayStore {
  private readonly memory = new MemoryStore();
  private loaded = false;

  constructor(private readonly path: string) {}

  private async load(): Promise<void> {
    if (this.loaded) return;
    this.loaded = true;
    try {
      const parsed = JSON.parse(readFileSync(this.path, "utf8")) as FileShape;
      for (const thread of parsed.threads ?? []) {
        await this.memory.createThread(thread);
      }
    } catch {
      // Missing file means an empty store.
    }
  }

  private async persist(): Promise<void> {
    const threads = await Promise.all(
      (await this.memory.listThreads(10_000)).map(async (summary) => {
        const thread = await this.memory.getThread(summary.id);
        if (!thread) throw new Error(`Unknown thread ${summary.id}`);
        return thread;
      }),
    );
    mkdirSync(dirname(this.path), { recursive: true });
    writeFileSync(this.path, `${JSON.stringify({ threads }, null, 2)}\n`);
  }

  async createThread(thread: RelayThread): Promise<void> {
    await this.load();
    await this.memory.createThread(thread);
    await this.persist();
  }

  async getThread(id: string): Promise<RelayThread | undefined> {
    await this.load();
    return this.memory.getThread(id);
  }

  async listThreads(limit?: number): Promise<ThreadSummary[]> {
    await this.load();
    return this.memory.listThreads(limit);
  }

  async appendMessage(
    ...args: Parameters<RelayStore["appendMessage"]>
  ): Promise<RelayThread> {
    await this.load();
    const thread = await this.memory.appendMessage(...args);
    await this.persist();
    return thread;
  }
}
