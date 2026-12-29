import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { randomToken } from "./crypto.js";

export type StoreKind = "memory" | "sqlite" | "file" | "upstash" | "blob";

export interface RelayConfig {
  port: number;
  host: string;
  publicUrl: string;
  store: StoreKind;
  sqlitePath: string;
  filePath: string;
  clientToken: string;
  signingSecret: string;
  grokBotWebhookUrl: string;
  grokBotWebhookSecret: string;
  relayUrl: string;
  mcpHttpToken: string;
  mcpPathSecret: string;
  allowedHosts: string[];
  upstashUrl: string;
  upstashToken: string;
  maxWaitMs: number;
  defaultWaitSeconds: number;
  threadTtlSeconds: number;
  idempotencyTtlSeconds: number;
  rateLimitPerMinute: number;
  requestMaxBytes: number;
  callbackMaxBytes: number;
}

function env(name: string): string {
  return process.env[name]?.trim() ?? "";
}

function resolveStoreKind(): StoreKind {
  const explicit = env("STORE");
  if (explicit) return explicit as StoreKind;
  const onVercel = Boolean(env("VERCEL") || env("VERCEL_URL"));
  if (onVercel && env("BLOB_READ_WRITE_TOKEN")) return "blob";
  return "sqlite";
}

function loadOrCreateDevSecrets(): { clientToken: string; signingSecret: string } {
  const path = resolve(".data/dev-secrets.json");
  try {
    const parsed = JSON.parse(readFileSync(path, "utf8")) as {
      clientToken?: string;
      signingSecret?: string;
    };
    if (parsed.clientToken && parsed.signingSecret) {
      return { clientToken: parsed.clientToken, signingSecret: parsed.signingSecret };
    }
  } catch {
    // First run, or the file is unreadable. Create a new local secret file.
  }
  const created = { clientToken: randomToken(), signingSecret: randomToken() };
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(created, null, 2)}\n`, { mode: 0o600 });
  return created;
}

export function loadConfig(overrides: Partial<RelayConfig> = {}): RelayConfig {
  const port = overrides.port ?? Number(env("PORT") || "8787");
  const host = overrides.host ?? (env("HOST") || "127.0.0.1");
  const vercelHost = env("VERCEL_URL");
  const publicUrl = (
    overrides.publicUrl ||
    env("PUBLIC_URL") ||
    (vercelHost ? `https://${vercelHost}` : "") ||
    `http://${host === "0.0.0.0" ? "127.0.0.1" : host}:${port}`
  ).replace(/\/$/, "");
  const store = overrides.store ?? resolveStoreKind();
  const production = env("NODE_ENV") === "production";
  let clientToken = overrides.clientToken || env("RELAY_CLIENT_TOKEN");
  let signingSecret = overrides.signingSecret || env("RELAY_SIGNING_SECRET");

  if (!clientToken || !signingSecret) {
    if (production || overrides.clientToken === "" || overrides.signingSecret === "") {
      throw new Error("RELAY_CLIENT_TOKEN and RELAY_SIGNING_SECRET are required.");
    }
    const generated = loadOrCreateDevSecrets();
    clientToken ||= generated.clientToken;
    signingSecret ||= generated.signingSecret;
  }

  const allowedHosts = env("ALLOWED_HOSTS")
    .split(",")
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);

  return {
    port,
    host,
    publicUrl,
    store,
    sqlitePath: env("SQLITE_PATH") || ".data/relay.sqlite",
    filePath: env("FILE_STORE_PATH") || ".data/relay.json",
    clientToken,
    signingSecret,
    grokBotWebhookUrl: env("GROK_BOT_WEBHOOK_URL"),
    grokBotWebhookSecret: env("GROK_BOT_WEBHOOK_SECRET"),
    relayUrl: (env("RELAY_URL") || publicUrl).replace(/\/$/, ""),
    mcpHttpToken: env("MCP_HTTP_TOKEN"),
    mcpPathSecret: env("MCP_PATH_SECRET"),
    allowedHosts,
    upstashUrl: env("UPSTASH_REDIS_REST_URL").replace(/\/$/, ""),
    upstashToken: env("UPSTASH_REDIS_REST_TOKEN"),
    maxWaitMs: Number(env("MAX_WAIT_SECONDS") || "45") * 1000,
    defaultWaitSeconds: Number(env("DEFAULT_WAIT_SECONDS") || "45"),
    threadTtlSeconds: Number(env("THREAD_TTL_SECONDS") || "604800"),
    idempotencyTtlSeconds: Number(env("IDEMPOTENCY_TTL_SECONDS") || "900"),
    rateLimitPerMinute: Number(env("RATE_LIMIT_PER_MINUTE") || "60"),
    requestMaxBytes: 32_768,
    callbackMaxBytes: 65_536,
    ...overrides,
  };
}
