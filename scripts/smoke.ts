import { startFakeGrokBot, startTestRelay } from "../tests/helpers.js";

const grok = await startFakeGrokBot();
const relay = await startTestRelay(grok.url, 18790);

const created = await fetch(`${relay.url}/v1/threads`, {
  method: "POST",
  headers: {
    authorization: "Bearer test-client-token",
    "content-type": "application/json",
  },
  body: JSON.stringify({ message: "Smoke test the relay" }),
});
const thread = (await created.json()) as { thread_id: string };
const waited = await fetch(`${relay.url}/v1/threads/${thread.thread_id}/wait?timeout_ms=3000`, {
  headers: { authorization: "Bearer test-client-token" },
});
const body = await waited.json();
console.log(JSON.stringify(body, null, 2));

await relay.close();
await grok.close();

if (!created.ok || (body as { status?: string }).status !== "done") {
  process.exit(1);
}
