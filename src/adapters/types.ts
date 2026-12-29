export interface AdapterSendInput {
  threadId: string;
  messageId: string;
  kind: "request" | "followup";
  message: string;
  callbackUrl: string;
  callbackToken: string;
  history: Array<{ role: string; kind: string; body: string }>;
}

export interface AdapterSendResult {
  accepted: boolean;
  runId?: string;
  detail?: string;
}

export interface AgentAdapter {
  readonly id: string;
  send(input: AdapterSendInput): Promise<AdapterSendResult>;
}
