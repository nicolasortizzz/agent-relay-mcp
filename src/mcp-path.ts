import type { RelayConfig } from "./config.js";
import { bearerToken, safeEqual } from "./crypto.js";

export function matchMcpPath(pathname: string): { matched: boolean; pathSecret?: string } {
  if (pathname === "/mcp" || pathname === "/mcp/") return { matched: true };
  const match = /^\/mcp\/([^/]+)\/?$/.exec(pathname);
  if (!match?.[1]) return { matched: false };
  return { matched: true, pathSecret: decodeURIComponent(match[1]) };
}

export function authorizeMcp(request: Request, config: RelayConfig, pathSecret?: string): Response | undefined {
  if (config.mcpPathSecret) {
    if (pathSecret && safeEqual(pathSecret, config.mcpPathSecret)) return undefined;
    if (!pathSecret && !config.mcpHttpToken) {
      return Response.json({ error: "MCP path secret required" }, { status: 401 });
    }
  }

  if (config.mcpHttpToken) {
    const token = bearerToken(request.headers.get("authorization"));
    if (token && safeEqual(token, config.mcpHttpToken)) return undefined;
    if (!config.mcpPathSecret || !pathSecret) {
      return Response.json({ error: "Invalid MCP token" }, { status: 401 });
    }
  }

  if (config.mcpPathSecret && pathSecret && !safeEqual(pathSecret, config.mcpPathSecret)) {
    return Response.json({ error: "Invalid MCP path secret" }, { status: 401 });
  }

  return undefined;
}

/** Vercel catch-all functions receive `/api/...`; local and rewritten requests keep the public path. */
export function publicPathname(url: URL): string {
  if (url.pathname === "/api") return "/";
  if (url.pathname.startsWith("/api/")) return url.pathname.slice(4);
  return url.pathname;
}
