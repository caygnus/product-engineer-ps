import type {
  ConnectionState,
  CursorErrorBody,
  RunStatus,
  StreamEvent,
} from "../shared/types";

export type StreamClientOptions = {
  runId: string;
  /** Last applied sequence; 0 means start from beginning. */
  initialCursor?: number;
  onEvent: (event: StreamEvent) => void;
  onConnectionState: (state: ConnectionState) => void;
  onCursorError?: (body: CursorErrorBody) => void;
  onFatal?: (message: string) => void;
  /** Max reconnect attempts for transport drops while run is still active. */
  maxReconnectAttempts?: number;
};

/**
 * Browser SSE client with cursor-based resume and exponential backoff.
 * Deduplication is by event.sequence (server-defined order).
 */
export class ResumableStreamClient {
  private es: EventSource | null = null;
  private cursor: number;
  private stopped = false;
  private attempts = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private runTerminal: RunStatus | null = null;
  private readonly seen = new Set<number>();
  private readonly maxAttempts: number;

  constructor(private readonly options: StreamClientOptions) {
    this.cursor = options.initialCursor ?? 0;
    this.maxAttempts = options.maxReconnectAttempts ?? 8;
  }

  getCursor(): number {
    return this.cursor;
  }

  start(): void {
    this.stopped = false;
    this.open();
  }

  /** Simulate a dropped connection without clearing cursor (for demos/tests). */
  dropConnection(): void {
    this.es?.close();
    this.es = null;
    this.options.onConnectionState("disconnected");
  }

  /** Manual resume after dropConnection / disconnect. */
  resume(): void {
    if (this.stopped || this.runTerminal) return;
    this.attempts = 0;
    this.open();
  }

  stop(): void {
    this.stopped = true;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.es?.close();
    this.es = null;
  }

  private open(): void {
    if (this.stopped) return;
    this.es?.close();

    const url = `/api/runs/${this.options.runId}/stream?cursor=${this.cursor}`;
    this.options.onConnectionState(
      this.attempts > 0 ? "reconnecting" : "connected",
    );

    const es = new EventSource(url);
    this.es = es;

    es.addEventListener("open", () => {
      this.attempts = 0;
      this.options.onConnectionState("connected");
    });

    es.addEventListener("stream", (msg) => {
      const event = JSON.parse((msg as MessageEvent).data) as StreamEvent;
      this.applyEvent(event);
    });

    es.addEventListener("cursor_error", (msg) => {
      const body = JSON.parse((msg as MessageEvent).data) as CursorErrorBody;
      this.options.onCursorError?.(body);
      this.options.onConnectionState("failed");
      this.stop();
    });

    es.addEventListener("error", () => {
      // EventSource also fires this on parse/network issues; message events use named handlers.
    });

    es.onerror = () => {
      es.close();
      this.es = null;
      if (this.stopped || this.runTerminal) return;
      this.scheduleReconnect();
    };
  }

  private applyEvent(event: StreamEvent): void {
    if (this.seen.has(event.sequence)) return;
    this.seen.add(event.sequence);
    this.cursor = Math.max(this.cursor, event.sequence);
    this.options.onEvent(event);

    if (event.type === "status" && event.status && event.status !== "running") {
      this.runTerminal = event.status;
      this.options.onConnectionState(
        event.status === "completed" ? "completed" : "failed",
      );
      this.stop();
    }
  }

  private scheduleReconnect(): void {
    this.attempts += 1;
    if (this.attempts > this.maxAttempts) {
      this.options.onConnectionState("disconnected");
      this.options.onFatal?.(
        `reconnect exhausted after ${this.maxAttempts} attempts (cursor=${this.cursor})`,
      );
      return;
    }

    this.options.onConnectionState("reconnecting");
    const delay = Math.min(4000, 200 * 2 ** (this.attempts - 1));
    this.reconnectTimer = setTimeout(() => this.open(), delay);
  }
}

/** Reconstruct displayed assistant text from chunk events only. */
export function assembleText(events: StreamEvent[]): string {
  return events
    .filter((e) => e.type === "chunk" && e.text)
    .sort((a, b) => a.sequence - b.sequence)
    .map((e) => e.text!)
    .join("");
}
