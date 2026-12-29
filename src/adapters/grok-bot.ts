import type { AdapterSendInput, AdapterSendResult, AgentAdapter } from "./types.js";

export interface GrokBotAdapterOptions {
  webhookUrl: string;
  webhookSecret: string;
  fetchImpl?: typeof fetch;
}

/**
 * Wakes a Grok Bot routine through its webhook.
 * Official contract: POST the routine URL with `Authorization: Bearer <key>`.
 * HTTP 200 means the run started, not that the work finished.
 * https://docs.grok.com/grok-bot/routine-triggers
 */
export class GrokBotAdapter implements AgentAdapter {
  readonly id = "grok-bot";

  constructor(private readonly options: GrokBotAdapterOptions) {}

  async send(input: AdapterSendInput): Promise<AdapterSendResult> {
    if (!this.options.webhookUrl || !this.options.webhookSecret) {
      return {
        accepted: false,
        detail: "GROK_BOT_WEBHOOK_URL and GROK_BOT_WEBHOOK_SECRET are not set.",
      };
    }

    const context = [
      "Agent relay request.",
      `thread_id: ${input.threadId}`,
      `message_id: ${input.messageId}`,
      `kind: ${input.kind}`,
      `callback_url: ${input.callbackUrl}`,
      "Read the JSON body, do the work, and POST progress and the final reply to callback_url.",
      "Send the callback token as Authorization: Bearer <callback_token>.",
      "",
      input.message,
    ].join("\n");

    const body = {
      context,
      relay: {
        thread_id: input.threadId,
        message_id: input.messageId,
        kind: input.kind,
        message: input.message,
        callback_url: input.callbackUrl,
        callback_token: input.callbackToken,
        history: input.history,
      },
    };

    const fetchImpl = this.options.fetchImpl ?? fetch;
    const response = await fetchImpl(this.options.webhookUrl, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.options.webhookSecret}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    });

    const text = await response.text();
    if (response.status !== 200) {
      return {
        accepted: false,
        detail: `Grok Bot webhook returned HTTP ${response.status}: ${text.slice(0, 300)}`,
      };
    }

    let runId: string | undefined;
    try {
      const parsed = JSON.parse(text) as { runUuid?: string; success?: boolean };
      runId = parsed.runUuid;
    } catch {
      // A 200 with a non-JSON body still means the routine accepted the call.
    }

    return { accepted: true, runId, detail: "Grok Bot accepted the webhook and started a run." };
  }
}
