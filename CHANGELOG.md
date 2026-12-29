# Changelog

## 0.1.3 - 2026-12-29

- Replaced the Vercel catch-all function with one Node function file per public route, because nested `/api/...` paths returned platform 404s.
- Documented that `STORE=blob` or an unset `STORE` uses Blob, while an explicit `STORE=upstash` wins.

## 0.1.2 - 2026-12-29

- Added `STORE=blob` using a private Vercel Blob store.
- On Vercel, Blob is selected automatically when `STORE` is unset and `BLOB_READ_WRITE_TOKEN` is present.
- Upstash remains available as an optional store.

## 0.1.1 - 2026-12-29

- Stateless Streamable HTTP on Vercel through `api/[[...path]].ts`, with `maxDuration` 60.
- Upstash store covers threads, idempotency, rate limits, and TTL cleanup.
- `ask_grokbot` and `get_reply` default to a 45 second wait and return `pending` plus `thread_id`.
- Request idempotency, webhook retries, safe duplicate callbacks, and `/mcp/<secret>`.
- Bilingual tool descriptions and a `relay_health` tool.

## 0.1.0 - 2026-12-29

- Relay HTTP API for threads, follow-ups, long-poll, and Grok Bot callbacks.
- MCP tools: `ask_grokbot`, `get_reply`, `list_threads`, `send_followup`.
- stdio transport for Codex, Cursor, and Claude Desktop.
- Streamable HTTP transport at `/mcp`.
- Grok Bot webhook adapter using `Authorization: Bearer`.
- SQLite, memory, file, and Upstash stores.
- English and Spanish routine prompts.
- Tests with a fake Grok Bot webhook that calls back.
