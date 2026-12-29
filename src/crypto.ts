import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString("base64url");
}

export function sha256Hex(value: string): string {
  return createHmac("sha256", "agent-relay-mcp").update(value).digest("hex");
}

export function safeEqual(left: string, right: string): boolean {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  if (a.length !== b.length) {
    return false;
  }
  return timingSafeEqual(a, b);
}

export function threadCallbackToken(signingSecret: string, threadId: string): string {
  return createHmac("sha256", signingSecret).update(`thread:${threadId}`).digest("base64url");
}

export function signBody(token: string, timestamp: string, body: string): string {
  return createHmac("sha256", token).update(`${timestamp}.${body}`).digest("hex");
}

export function hashRequestId(value: string): string {
  return createHmac("sha256", "agent-relay-idempotency").update(value).digest("hex");
}

export function bearerToken(header: string | null): string | undefined {
  if (!header) return undefined;
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  return match?.[1]?.trim() || undefined;
}
