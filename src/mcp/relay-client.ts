export interface RelayClientOptions {
  relayUrl: string;
  clientToken: string;
  fetchImpl?: typeof fetch;
}

export interface PublicThread {
  thread_id: string;
  status: "pending" | "done" | "failed";
  title: string;
  cursor: number;
  last_error?: string;
  latest_reply?: string;
  next_step?: string;
  progress?: string[];
  messages: Array<{ role: string; kind: string; body: string; seq: number }>;
}

export class RelayClient {
  constructor(private readonly options: RelayClientOptions) {}

  async create(message: string, threadId?: string, requestId?: string): Promise<PublicThread> {
    return this.request("/v1/threads", {
      method: "POST",
      body: JSON.stringify({ message, thread_id: threadId, request_id: requestId }),
    });
  }

  async get(threadId: string): Promise<PublicThread> {
    return this.request(`/v1/threads/${encodeURIComponent(threadId)}`);
  }

  async list(): Promise<{ threads: Array<{ id: string; status: string; title: string; updatedAt: string }> }> {
    return this.request("/v1/threads");
  }

  async wait(threadId: string, timeoutMs: number): Promise<PublicThread> {
    const params = new URLSearchParams({
      timeout_ms: String(timeoutMs),
    });
    return this.request(`/v1/threads/${encodeURIComponent(threadId)}/wait?${params}`);
  }

  async health(): Promise<{ ok: boolean; service: string }> {
    const fetchImpl = this.options.fetchImpl ?? fetch;
    const response = await fetchImpl(`${this.options.relayUrl}/health`);
    return (await response.json()) as { ok: boolean; service: string };
  }

  private async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const fetchImpl = this.options.fetchImpl ?? fetch;
    const response = await fetchImpl(`${this.options.relayUrl}${path}`, {
      ...init,
      headers: {
        Authorization: `Bearer ${this.options.clientToken}`,
        "Content-Type": "application/json",
        ...(init.headers ?? {}),
      },
    });
    const payload = (await response.json()) as T & { error?: string };
    if (!response.ok) {
      throw new Error(payload.error ?? `Relay returned HTTP ${response.status}`);
    }
    return payload;
  }
}
