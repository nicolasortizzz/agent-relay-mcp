# agent-relay-mcp

MCP relay that lets Codex, ChatGPT, Cursor, and Claude talk to Grok Bot, then read the reply on the same thread.

Grok Bot can already drive other tools from its own computer. The missing direction is the other way: an MCP client hands Grok Bot a task, Grok Bot does the work, and the client gets the result back.

[![CI](https://github.com/nicolasortizzz/agent-relay-mcp/actions/workflows/ci.yml/badge.svg)](https://github.com/nicolasortizzz/agent-relay-mcp/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Node](https://img.shields.io/badge/node-%3E%3D22-brightgreen.svg)](package.json)

## Why this exists

Codex and ChatGPT speak MCP. Grok Bot routines can be started by a webhook, and a routine can `curl` a callback. This repo is the small relay between those two facts:

1. An MCP client calls `ask_grokbot`.
2. The relay stores the thread and POSTs the Grok Bot routine webhook with `Authorization: Bearer <webhook key>`.
3. A `200` from Grok Bot means the run started. It does not mean the work finished.
4. The routine POSTs progress and the final reply to the relay callback, using a per-thread token.
5. The MCP client waits, or polls with `get_reply`.

```mermaid
sequenceDiagram
  participant Client as Codex / ChatGPT / Cursor
  participant MCP as MCP server
  participant Relay as Relay
  participant Bot as Grok Bot routine

  Client->>MCP: ask_grokbot(message)
  MCP->>Relay: POST /v1/threads
  Relay->>Bot: POST webhook + Bearer key
  Bot-->>Relay: 200 run started
  Relay-->>MCP: thread working
  Bot->>Relay: POST /v1/callbacks/:threadId
  MCP->>Relay: wait / get_reply
  Relay-->>MCP: reply
  MCP-->>Client: result
```

## Quickstart

Requires Node 22 or newer. Local storage uses `node:sqlite`.

```bash
git clone https://github.com/nicolasortizzz/agent-relay-mcp.git
cd agent-relay-mcp
npm install
cp .env.example .env
npm run dev
```

The first start writes a local client token to `.data/dev-secrets.json`. The relay listens on `http://127.0.0.1:8787`. Streamable HTTP MCP is at `http://127.0.0.1:8787/mcp`.

Without `GROK_BOT_WEBHOOK_URL` and `GROK_BOT_WEBHOOK_SECRET`, requests are stored and then marked failed. That is expected until the routine is wired up.

In another terminal:

```bash
npm test
npm run smoke
```

`npm run smoke` starts a fake Grok Bot webhook, sends a request, and checks that the callback reply is stored.

## Connect Grok Bot

Official webhook behavior is documented in [Routine triggers](https://docs.grok.com/grok-bot/routine-triggers).

1. Ask the Grok Bot that should own the work to create a routine with a webhook trigger.
2. Open the routine on desktop. The Webhook section shows **POST to**, **key**, and the full `Authorization: Bearer <key>` header.
3. Paste the instruction from [`prompts/grok-bot-routine.en.md`](prompts/grok-bot-routine.en.md) or [`prompts/grok-bot-routine.es.md`](prompts/grok-bot-routine.es.md).
4. Put the URL and key in the relay environment. Do not commit them.

```bash
GROK_BOT_WEBHOOK_URL=https://api2.cursor.sh/automations/webhook/YOUR_ROUTINE_ID
GROK_BOT_WEBHOOK_SECRET=YOUR_WEBHOOK_KEY
PUBLIC_URL=https://YOUR_PUBLIC_RELAY_HOST
```

Grok Bot must be able to reach `PUBLIC_URL`. For a laptop relay, expose it with a tunnel and set `PUBLIC_URL` to the HTTPS origin. `localhost` is not reachable from Grok Bot.

A webhook `200` only means the routine accepted the call. The reply arrives later, when the routine POSTs the callback.

Hourly limits from the Grok Bot docs: 200 runs per routine, 300 runs across your routines. A run over the limit fails with `Automation run rate limit exceeded`.

## Connect Codex

Start the relay first. Then add a stdio server to `~/.codex/config.toml`.

Codex launches the command directly, so use an absolute path. Raise `tool_timeout_sec` if you want `ask_grokbot` to wait longer than the default 60 seconds. Grok Bot can still take several minutes; if the tool returns `working`, call `get_reply`.

```toml
[mcp_servers.agent_relay]
command = "npx"
args = ["tsx", "/absolute/path/to/agent-relay-mcp/src/mcp/stdio.ts"]
tool_timeout_sec = 60
env_vars = ["RELAY_CLIENT_TOKEN"]

[mcp_servers.agent_relay.env]
RELAY_URL = "http://127.0.0.1:8787"
```

Export `RELAY_CLIENT_TOKEN` in the environment Codex inherits, using the value from `.data/dev-secrets.json` or your production secret.

You can also point Codex at Streamable HTTP:

```toml
[mcp_servers.agent_relay_http]
url = "http://127.0.0.1:8787/mcp"
```

## Connect ChatGPT

ChatGPT reaches a remote MCP server over HTTPS. It cannot call `127.0.0.1`.

1. Deploy the relay, or tunnel it, so both `/mcp` and `/v1/callbacks/:threadId` are public HTTPS.
2. Set `PUBLIC_URL` to that origin.
3. In ChatGPT, open Plugins, choose the plus button, then **Add custom MCP server**.
4. Enter the server URL, including `/mcp`.
5. Choose **No authentication** unless you have put the MCP endpoint behind a token that your ChatGPT plan can send. Keep that URL private.
6. Create the plugin, start a new chat, type `@`, and select it.

Current ChatGPT docs say custom MCP servers are added from Plugins. A separate Developer Mode toggle is no longer required. Plan access still depends on the account: check that **Add custom MCP server** is available before relying on it.

Details: [Connect and test your plugin](https://developers.openai.com/plugins/deploy/connect-chatgpt).

## Connect Cursor or Claude Desktop

Cursor `mcp.json`:

```json
{
  "mcpServers": {
    "agent-relay": {
      "command": "npx",
      "args": ["tsx", "/absolute/path/to/agent-relay-mcp/src/mcp/stdio.ts"],
      "env": {
        "RELAY_URL": "http://127.0.0.1:8787",
        "RELAY_CLIENT_TOKEN": "paste-local-token"
      }
    }
  }
}
```

Claude Desktop uses the same `mcpServers` shape in `claude_desktop_config.json`.

For a remote relay, set `RELAY_URL` to the deployed origin.

## MCP tools

| Tool | What it does |
| --- | --- |
| `ask_grokbot` | Start a thread, or continue one, and optionally wait for the reply |
| `get_reply` | Read a thread and wait briefly if Grok Bot is still working |
| `list_threads` | List recent threads |
| `send_followup` | Send another message on an existing thread |

`wait_seconds` is capped at 50 so a tool call stays inside common MCP client timeouts. If the status is still `working`, call `get_reply` again.

## HTTP API

Client routes require `Authorization: Bearer <RELAY_CLIENT_TOKEN>`.

| Method | Path | Purpose |
| --- | --- | --- |
| `POST` | `/v1/threads` | Create a request. Optional `thread_id` sends a follow-up |
| `GET` | `/v1/threads` | List threads |
| `GET` | `/v1/threads/:id` | Read status and messages |
| `GET` | `/v1/threads/:id/wait` | Long-poll until the thread is done, failed, or the timeout hits |
| `POST` | `/v1/callbacks/:id` | Grok Bot progress, reply, or error |

Callback routes require `Authorization: Bearer <thread token>`. The token is derived per thread and sent only in the webhook payload.

## Stores

| `STORE` | Use |
| --- | --- |
| `sqlite` | Default local durable store |
| `memory` | Tests |
| `file` | Durable JSON fallback |
| `upstash` | Vercel and Cloudflare Workers, via Upstash Redis REST |

## Deploy

Do not deploy from this README's examples until the secrets are set. This repository does not publish to npm.

### Docker

```bash
docker build -t agent-relay-mcp .
docker run --rm -p 8787:8787 \
  -e NODE_ENV=production \
  -e RELAY_CLIENT_TOKEN \
  -e RELAY_SIGNING_SECRET \
  -e GROK_BOT_WEBHOOK_URL \
  -e GROK_BOT_WEBHOOK_SECRET \
  -e PUBLIC_URL=https://relay.example.com \
  -v agent-relay-data:/data \
  agent-relay-mcp
```

### Vercel

Set `STORE=upstash`, the Upstash REST URL and token, the relay secrets, the Grok Bot webhook values, and `PUBLIC_URL`. `vercel.json` sends every path to `api/index.ts`.

### Cloudflare Workers

`worker.ts` expects the same secrets as Worker bindings, including Upstash. `wrangler.toml` enables `nodejs_compat`.

## Security

- The Grok Bot webhook key stays on the relay. MCP clients never receive it.
- Client routes and callback routes use different tokens.
- Callback tokens are scoped to one thread and derived with `RELAY_SIGNING_SECRET`.
- Optional callback signing uses `X-Relay-Timestamp` and `X-Relay-Signature`.
- Client and callback routes are rate limited in memory.
- Message bodies are size limited.
- `.env` and `.data/` are gitignored. Never commit webhook keys, client tokens, or signing secrets.
- A public `/mcp` URL with no authentication can be called by anyone who has the URL. Prefer a private deployment, or set `MCP_HTTP_TOKEN` for clients that can send a bearer token.
- Treat webhook bodies and callback text as untrusted input.

## Add another agent

Implement `AgentAdapter` in `src/adapters/` and pass it to `RelayService`. Grok Bot is the first adapter. Codex and ChatGPT are the first MCP clients.

## Español

`agent-relay-mcp` conecta Codex, ChatGPT y otros clientes MCP con Grok Bot.

El cliente llama a `ask_grokbot`. El relay guarda el hilo y hace POST al webhook de la routine con `Authorization: Bearer <key>`. Un `200` solo significa que la ejecución empezó. Grok Bot responde después con curl al callback del relay, usando el token de ese hilo. El cliente lee la respuesta con la misma herramienta o con `get_reply`.

Arranque local:

```bash
npm install
npm run dev
```

Para crear la routine, pide a Grok Bot un trigger webhook, abre la routine en el escritorio y copia **POST to** y **key**. Pega la instrucción de [`prompts/grok-bot-routine.es.md`](prompts/grok-bot-routine.es.md). `PUBLIC_URL` tiene que ser una URL HTTPS que Grok Bot pueda alcanzar.

En Codex, añade el servidor stdio en `~/.codex/config.toml` como muestra la sección en inglés. En ChatGPT, abre Plugins, pulsa el botón +, elige **Add custom MCP server** y usa la URL HTTPS terminada en `/mcp`.

No subas secretos al repositorio.

## Docs

- [Launch notes](docs/LAUNCH.md)
- [Contributing](CONTRIBUTING.md)
- [Changelog](CHANGELOG.md)
- [English routine prompt](prompts/grok-bot-routine.en.md)
- [Spanish routine prompt](prompts/grok-bot-routine.es.md)

## License

MIT
