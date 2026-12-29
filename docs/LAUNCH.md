# Launch notes

Share `agent-relay-mcp` only in places where a relay between MCP clients and Grok Bot is on topic. Post once per community, answer replies, and do not use bots, fake accounts, or mass messages.

Repository: https://github.com/nicolasortizzz/agent-relay-mcp

## Where to share

- Show HN
- r/mcp
- r/OpenAI
- r/ChatGPTCoding
- Codex community spaces and GitHub Discussions on openai/codex, when the post is about MCP setup
- OpenAI Developer Community, in a thread about custom MCP servers
- MCP directories and awesome-mcp lists, as a normal pull request that follows each list's rules
- dev.to
- X
- LinkedIn

Read each community's current rules before posting. Some lists only accept projects that are already published or documented in a specific format.

## Draft: Show HN

Title: Show HN: Agent Relay MCP – let Codex or ChatGPT hand work to Grok Bot

Text:

I kept losing context when Codex and Grok Bot had to work on the same task. Grok Bot can already be woken by a routine webhook, and a routine can curl a callback. This repo is a small relay plus an MCP server for the other direction.

Codex or ChatGPT calls ask_grokbot. The relay stores the thread and POSTs the Grok Bot webhook. Grok Bot does the work and POSTs the reply back with a per-thread token. The client polls get_reply if the run takes longer than one tool call.

Local mode uses SQLite. The webhook key stays on the relay. There is a fake webhook in the test suite so the callback loop can be checked without a live Bot.

https://github.com/nicolasortizzz/agent-relay-mcp

## Draft: r/mcp

Title: MCP relay for Codex/ChatGPT to Grok Bot, with webhook callbacks

Text:

I published agent-relay-mcp, an MCP server that lets an MCP client hand a task to Grok Bot and read the reply on the same thread.

The server speaks stdio for Codex, Cursor, and Claude Desktop, and Streamable HTTP at /mcp for remote clients. The relay stores threads, calls the Grok Bot routine webhook, and accepts progress or reply callbacks. A 200 from the webhook only means the routine started.

Repo: https://github.com/nicolasortizzz/agent-relay-mcp

Happy to hear where the thread model or the wait/poll split is awkward in a real client.

## Draft: r/OpenAI

Title: Letting ChatGPT hand a task to Grok Bot through a custom MCP server

Text:

ChatGPT can call a custom MCP server. Grok Bot can start a routine from a webhook and POST a result back. agent-relay-mcp sits between those two:

1. Add the relay's HTTPS /mcp URL as a custom MCP server.
2. ChatGPT calls ask_grokbot.
3. Grok Bot runs the saved routine and curls the callback.
4. ChatGPT reads the reply with get_reply if the first wait is not enough.

The README includes the routine prompt and the ChatGPT setup steps. Custom MCP availability depends on the ChatGPT plan.

https://github.com/nicolasortizzz/agent-relay-mcp

## Draft: r/ChatGPTCoding

Title: Codex MCP server that sends work to Grok Bot and waits for the callback

Text:

If you use Codex and Grok Bot together, this is a small MCP relay for that handoff. Codex starts the stdio server, ask_grokbot creates a thread, and Grok Bot replies by POSTing the relay callback. Follow-ups stay on the same thread_id.

Config example for ~/.codex/config.toml is in the README.

https://github.com/nicolasortizzz/agent-relay-mcp

## Draft: Codex community

Title: MCP relay so Codex can ask Grok Bot and read the reply

Text:

I wrote an MCP server for a specific gap: Codex can call tools, and Grok Bot routines can be started by webhook, but Codex does not get the routine result unless something stores the callback.

agent-relay-mcp stores the thread, wakes the routine, and exposes get_reply. The Codex config uses stdio and RELAY_URL. tool_timeout_sec still matters, because a Grok Bot run can outlast one tool call.

https://github.com/nicolasortizzz/agent-relay-mcp

## Draft: awesome-mcp / directory PR

Title: Add agent-relay-mcp

Text:

Adds agent-relay-mcp, an MCP relay that lets Codex, ChatGPT, and other MCP clients send a task to a Grok Bot webhook routine and read the callback reply.

- stdio and Streamable HTTP
- thread store with SQLite locally and Upstash for serverless
- no API keys beyond the owner's Grok Bot webhook key

https://github.com/nicolasortizzz/agent-relay-mcp

## Draft: dev.to

Title: A callback relay between Codex and Grok Bot

Text:

Grok Bot webhook routines return 200 when a run starts, not when the work is done. MCP clients expect a tool result. The useful design is a thread, a callback token, and a second tool that reads the reply.

This post walks through agent-relay-mcp: the MCP tools, the relay endpoints, and the routine prompt that tells Grok Bot to curl the callback.

https://github.com/nicolasortizzz/agent-relay-mcp

## Draft: X

Codex and ChatGPT can call MCP tools. Grok Bot routines can start from a webhook and curl a callback.

agent-relay-mcp connects those two sides: ask_grokbot, a stored thread, and get_reply when the Bot finishes.

https://github.com/nicolasortizzz/agent-relay-mcp

## Draft: LinkedIn

I published agent-relay-mcp, a small open-source relay for people who use Codex or ChatGPT together with Grok Bot.

An MCP client sends a task. The relay wakes a Grok Bot routine through its webhook. The routine posts progress and the final reply back to the relay. The client reads that reply on the same thread.

The project includes local SQLite mode, tests with a fake webhook, and setup notes for Codex and ChatGPT.

https://github.com/nicolasortizzz/agent-relay-mcp
