export type ThreadStatus = "pending" | "working" | "done" | "failed";

export type MessageRole = "client" | "agent" | "system";

export type MessageKind = "request" | "followup" | "progress" | "reply" | "error";

export interface RelayMessage {
  id: string;
  threadId: string;
  role: MessageRole;
  kind: MessageKind;
  body: string;
  createdAt: string;
  seq: number;
}

export interface RelayThread {
  id: string;
  status: ThreadStatus;
  title: string;
  createdAt: string;
  updatedAt: string;
  cursor: number;
  lastError?: string;
  messages: RelayMessage[];
}

export interface ThreadSummary {
  id: string;
  status: ThreadStatus;
  title: string;
  createdAt: string;
  updatedAt: string;
  cursor: number;
}

export interface CallbackPayload {
  type: "progress" | "reply" | "error";
  text: string;
}
