import { loadConfig, type StoreKind } from "../src/config.js";
import { createFetchApp } from "../src/fetch-app.js";
import { createStore } from "../src/store/index.js";

export const config = {
  runtime: "nodejs",
  maxDuration: 60,
};

let appPromise: Promise<ReturnType<typeof createFetchApp>> | undefined;

function vercelStoreKind(): StoreKind {
  const explicit = process.env.STORE?.trim();
  if (explicit === "memory" && process.env.ALLOW_MEMORY_STORE === "1") return "memory";
  if (explicit === "upstash" || explicit === "blob" || explicit === "memory") return explicit;
  if (process.env.BLOB_READ_WRITE_TOKEN?.trim()) return "blob";
  if (process.env.UPSTASH_REDIS_REST_URL?.trim() && process.env.UPSTASH_REDIS_REST_TOKEN?.trim()) {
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

async function handle(request: Request): Promise<Response> {
  try {
    const app = await getApp();
    return await app.fetch(request);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Relay failed to start";
    return Response.json({ error: message }, { status: 500 });
  }
}

export default {
  fetch: handle,
};

export const GET = handle;
export const POST = handle;
export const DELETE = handle;
export const OPTIONS = handle;
