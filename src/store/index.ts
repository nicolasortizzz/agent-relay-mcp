import type { RelayConfig } from "../config.js";
import { FileStore } from "./file.js";
import { MemoryStore } from "./memory.js";
import { SqliteStore } from "./sqlite.js";
import type { RelayStore } from "./types.js";
import { BlobStore, createVercelBlobClient } from "./blob.js";
import { UpstashStore } from "./upstash.js";

export async function createStore(config: RelayConfig): Promise<RelayStore> {
  switch (config.store) {
    case "memory":
      return new MemoryStore();
    case "file":
      return new FileStore(config.filePath);
    case "upstash":
      return new UpstashStore(config.upstashUrl, config.upstashToken, config.threadTtlSeconds);
    case "blob":
      return new BlobStore(createVercelBlobClient(), config.threadTtlSeconds, config.rateLimitPerMinute);
    case "sqlite":
      return new SqliteStore(config.sqlitePath);
    default:
      throw new Error(`Unknown STORE value: ${String(config.store)}`);
  }
}

export type { RelayStore } from "./types.js";
