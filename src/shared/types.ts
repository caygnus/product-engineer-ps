/** Shared wire + domain types for Problem 1. */

export type RunStatus =
  | "running"
  | "completed"
  | "failed"
  | "interrupted";

export type ConnectionState =
  | "connected"
  | "reconnecting"
  | "disconnected"
  | "completed"
  | "failed";

export type StreamEventType = "chunk" | "status";

/** One durable streamed event. Cursor = sequence (1-based per run). */
export interface StreamEvent {
  id: string;
  runId: string;
  conversationId: string;
  sequence: number;
  type: StreamEventType;
  text?: string;
  status?: RunStatus;
  createdAt: string;
}

export interface Conversation {
  id: string;
  createdAt: string;
}

export interface UserMessage {
  id: string;
  conversationId: string;
  content: string;
  createdAt: string;
}

export interface Run {
  id: string;
  conversationId: string;
  userMessageId: string;
  status: RunStatus;
  failAfterSequence: number | null;
  targetEventCount: number;
  errorMessage: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateMessageRequest {
  content: string;
  /** Deterministic demo: how many text chunks to emit (default 12). */
  eventCount?: number;
  /** If set, generator fails after emitting this many text chunks. */
  failAfter?: number;
  /** Delay between chunks in ms (default 40). */
  chunkDelayMs?: number;
}

export interface CreateMessageResponse {
  conversationId: string;
  userMessageId: string;
  runId: string;
  status: RunStatus;
}

export interface RunSnapshot {
  run: Run;
  userMessage: UserMessage;
  events: StreamEvent[];
  nextSequence: number;
}

export interface CursorErrorBody {
  error: "cursor_unavailable";
  message: string;
  runId: string;
  earliestSequence: number;
  latestSequence: number;
  status: RunStatus;
}
