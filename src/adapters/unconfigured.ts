import type { AdapterSendResult, AgentAdapter } from "./types.js";

export class UnconfiguredAdapter implements AgentAdapter {
  readonly id = "unconfigured";

  async send(): Promise<AdapterSendResult> {
    return {
      accepted: false,
      detail: "No agent adapter is configured. Set GROK_BOT_WEBHOOK_URL and GROK_BOT_WEBHOOK_SECRET.",
    };
  }
}
