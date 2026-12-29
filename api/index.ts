import { loadConfig } from "../src/config.js";
import { createFetchApp } from "../src/fetch-app.js";
import { createStore } from "../src/store/index.js";

const config = loadConfig({
  store: (process.env.STORE as "upstash" | "memory" | undefined) ?? "upstash",
});

if (config.store === "memory" && process.env.ALLOW_MEMORY_STORE !== "1") {
  throw new Error("Vercel needs STORE=upstash. Memory does not survive across invocations.");
}

const store = await createStore(config);
const app = createFetchApp(config, store);

export default {
  fetch(request: Request) {
    return app.fetch(request);
  },
};
