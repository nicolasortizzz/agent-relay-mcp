# Contributing

Thanks for helping with agent-relay-mcp.

## Setup

```bash
npm install
npm test
npm run lint
npm run typecheck
```

Node 22 or newer is required.

## Pull requests

- Keep the relay generic. Grok Bot is the first adapter, not the only possible one.
- Do not commit webhook URLs with real routine ids if they are private, webhook keys, client tokens, or signing secrets.
- Add or update a vitest case when you change thread, callback, or MCP behavior.
- Update the README when setup steps change.

## Good first issues

- Add a follow-up end-to-end test that reuses a thread.
- Persist rate-limit counters for multi-instance deploys.
- Add a second adapter that speaks the same callback contract.
- Document a Secure MCP Tunnel setup for a private relay.

## Security

Report a vulnerability privately to the repository owner. Do not open a public issue that includes a live token or webhook URL.
