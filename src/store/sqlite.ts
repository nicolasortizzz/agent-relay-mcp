import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { RelayMessage, RelayThread, ThreadStatus, ThreadSummary } from "../types.js";
import type { RelayStore } from "./types.js";

interface ThreadRow {
  id: string;
  status: ThreadStatus;
  title: string;
  created_at: string;
  updated_at: string;
  cursor: number;
  last_error: string | null;
}

interface MessageRow {
  id: string;
  thread_id: string;
  role: RelayMessage["role"];
  kind: RelayMessage["kind"];
  body: string;
  created_at: string;
  seq: number;
}

export class SqliteStore implements RelayStore {
  private readonly db: DatabaseSync;

  constructor(path: string) {
    if (path !== ":memory:") {
      mkdirSync(dirname(path), { recursive: true });
    }
    this.db = new DatabaseSync(path);
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS threads (
        id TEXT PRIMARY KEY,
        status TEXT NOT NULL,
        title TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        cursor INTEGER NOT NULL,
        last_error TEXT
      );
      CREATE TABLE IF NOT EXISTS messages (
        id TEXT PRIMARY KEY,
        thread_id TEXT NOT NULL,
        role TEXT NOT NULL,
        kind TEXT NOT NULL,
        body TEXT NOT NULL,
        created_at TEXT NOT NULL,
        seq INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS messages_thread_seq ON messages(thread_id, seq);
    `);
  }

  async createThread(thread: RelayThread): Promise<void> {
    this.db
      .prepare(
        `INSERT INTO threads (id, status, title, created_at, updated_at, cursor, last_error)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        thread.id,
        thread.status,
        thread.title,
        thread.createdAt,
        thread.updatedAt,
        thread.cursor,
        thread.lastError ?? null,
      );
    const insert = this.db.prepare(
      `INSERT INTO messages (id, thread_id, role, kind, body, created_at, seq)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const message of thread.messages) {
      insert.run(
        message.id,
        message.threadId,
        message.role,
        message.kind,
        message.body,
        message.createdAt,
        message.seq,
      );
    }
  }

  async getThread(id: string): Promise<RelayThread | undefined> {
    const row = this.db.prepare(`SELECT * FROM threads WHERE id = ?`).get(id) as unknown as ThreadRow | undefined;
    if (!row) return undefined;
    const messages = this.db
      .prepare(`SELECT * FROM messages WHERE thread_id = ? ORDER BY seq ASC`)
      .all(id) as unknown as MessageRow[];
    return this.toThread(row, messages);
  }

  async listThreads(limit = 50): Promise<ThreadSummary[]> {
    const rows = this.db
      .prepare(`SELECT * FROM threads ORDER BY updated_at DESC LIMIT ?`)
      .all(limit) as unknown as ThreadRow[];
    return rows.map((row) => ({
      id: row.id,
      status: row.status,
      title: row.title,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      cursor: row.cursor,
    }));
  }

  async appendMessage(
    threadId: string,
    message: Omit<RelayMessage, "seq">,
    status: ThreadStatus,
    lastError?: string,
  ): Promise<RelayThread> {
    const current = await this.getThread(threadId);
    if (!current) throw new Error(`Unknown thread ${threadId}`);
    const seq = current.cursor + 1;
    this.db
      .prepare(
        `INSERT INTO messages (id, thread_id, role, kind, body, created_at, seq)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(message.id, threadId, message.role, message.kind, message.body, message.createdAt, seq);
    this.db
      .prepare(
        `UPDATE threads SET status = ?, updated_at = ?, cursor = ?, last_error = ? WHERE id = ?`,
      )
      .run(status, message.createdAt, seq, lastError ?? null, threadId);
    const updated = await this.getThread(threadId);
    if (!updated) throw new Error(`Unknown thread ${threadId}`);
    return updated;
  }

  async close(): Promise<void> {
    this.db.close();
  }

  private toThread(row: ThreadRow, messages: MessageRow[]): RelayThread {
    return {
      id: row.id,
      status: row.status,
      title: row.title,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      cursor: row.cursor,
      lastError: row.last_error ?? undefined,
      messages: messages.map((message) => ({
        id: message.id,
        threadId: message.thread_id,
        role: message.role,
        kind: message.kind,
        body: message.body,
        createdAt: message.created_at,
        seq: message.seq,
      })),
    };
  }
}
