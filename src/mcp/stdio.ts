#!/usr/bin/env node
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { loadConfig } from "../config.js";
import { createRelayMcpServer } from "./server.js";

const config = loadConfig();

serveStdio(() =>
  createRelayMcpServer({
    relayUrl: config.relayUrl,
    clientToken: config.clientToken,
  }),
);
