# Changelog

## 0.1.0 - 2026-12-29

- Relay HTTP API for threads, follow-ups, long-poll, and Grok Bot callbacks.
- MCP tools: `ask_grokbot`, `get_reply`, `list_threads`, `send_followup`.
- stdio transport for Codex, Cursor, and Claude Desktop.
- Streamable HTTP transport at `/mcp`.
- Grok Bot webhook adapter using `Authorization: Bearer`.
- SQLite, memory, file, and Upstash stores.
- English and Spanish routine prompts.
- Tests with a fake Grok Bot webhook that calls back.
