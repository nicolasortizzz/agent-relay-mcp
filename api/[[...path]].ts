import { loadConfig } from "../src/config.js";
import { createFetchApp } from "../src/fetch-app.js";
import { createStore } from "../src/store/index.js";

export const config = {
  runtime: "nodejs",
  maxDuration: 60,
};

let appPromise: Promise<ReturnType<typeof createFetchApp>> | undefined;

async function getApp() {
  if (!appPromise) {
    appPromise = (async () => {
      const storeKind = process.env.STORE === "memory" && process.env.ALLOW_MEMORY_STORE === "1" ? "memory" : "upstash";
      const relayConfig = loadConfig({ store: storeKind });
      if (relayConfig.store !== "upstash" && process.env.ALLOW_MEMORY_STORE !== "1") {
        throw new Error("Vercel needs STORE=upstash. Memory does not survive across invocations.");
      }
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
