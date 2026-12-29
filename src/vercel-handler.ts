import { loadConfig, type StoreKind } from "./config.js";
import { createFetchApp } from "./fetch-app.js";
import { createStore } from "./store/index.js";

export const config = {
  runtime: "nodejs",
  maxDuration: 60,
};

let appPromise: Promise<ReturnType<typeof createFetchApp>> | undefined;

export function vercelStoreKind(env: NodeJS.ProcessEnv = process.env): StoreKind {
  const explicit = env.STORE?.trim();
  if (explicit === "memory" && env.ALLOW_MEMORY_STORE === "1") return "memory";
  if (explicit === "upstash" || explicit === "blob" || explicit === "memory") return explicit;
  if (env.BLOB_READ_WRITE_TOKEN?.trim()) return "blob";
  if (env.UPSTASH_REDIS_REST_URL?.trim() && env.UPSTASH_REDIS_REST_TOKEN?.trim()) {
    return "upstash";
  }
  throw new Error(
    "Vercel needs a durable store. Connect a private Blob store so BLOB_READ_WRITE_TOKEN is set, or set STORE=upstash with Upstash credentials.",
  );
}

async function getApp() {
  if (!appPromise) {
    appPromise = (async () => {
      const relayConfig = loadConfig({ store: vercelStoreKind() });
      const store = await createStore(relayConfig);
      return createFetchApp(relayConfig, store);
    })();
  }
  return appPromise;
}

export async function handleVercelRequest(request: Request): Promise<Response> {
  try {
    const app = await getApp();
    return await app.fetch(request);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Relay failed to start";
    return Response.json({ error: message }, { status: 500 });
  }
}

const handler = {
  fetch: handleVercelRequest,
};

export default handler;

export const GET = handleVercelRequest;
export const POST = handleVercelRequest;
export const DELETE = handleVercelRequest;
export const OPTIONS = handleVercelRequest;
