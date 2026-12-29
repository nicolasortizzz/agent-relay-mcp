import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { publicPathname } from "../src/mcp-path.js";
import { vercelStoreKind } from "../src/vercel-handler.js";

const routeFiles = [
  "api/index.ts",
  "api/health.ts",
  "api/mcp.ts",
  "api/mcp/[secret].ts",
  "api/v1/threads.ts",
  "api/v1/threads/[threadId].ts",
  "api/v1/threads/[threadId]/wait.ts",
  "api/v1/callbacks/[threadId].ts",
];

describe("vercel routes", () => {
  it("ships one Node function file for every public path Vercel must serve", () => {
    for (const file of routeFiles) {
      expect(existsSync(file), file).toBe(true);
    }
    expect(existsSync("api/[[...path]].ts")).toBe(false);
  });

  it("maps rewritten Vercel paths back to the public relay paths", () => {
    expect(publicPathname(new URL("https://relay.example/api/mcp/secret-value"))).toBe("/mcp/secret-value");
    expect(publicPathname(new URL("https://relay.example/api/v1/threads/thr_1/wait"))).toBe(
      "/v1/threads/thr_1/wait",
    );
    expect(publicPathname(new URL("https://relay.example/api/v1/callbacks/thr_1"))).toBe(
      "/v1/callbacks/thr_1",
    );
  });

  it("lets an explicit STORE=upstash win over a Blob token", () => {
    expect(
      vercelStoreKind({
        STORE: "upstash",
        BLOB_READ_WRITE_TOKEN: "blob-token",
      }),
    ).toBe("upstash");
    expect(vercelStoreKind({ BLOB_READ_WRITE_TOKEN: "blob-token" })).toBe("blob");
    expect(vercelStoreKind({ STORE: "blob", BLOB_READ_WRITE_TOKEN: "blob-token" })).toBe("blob");
  });
});
