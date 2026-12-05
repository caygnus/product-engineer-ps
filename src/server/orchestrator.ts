import { EventEmitter } from "node:events";
import type { CreateMessageRequest, Run, StreamEvent } from "../shared/types.js";
import { generateChunks, GeneratorFailure } from "./generator.js";
import { EventStore } from "./store.js";

export type LiveEventPayload = {
  runId: string;
  event: StreamEvent;
};

/**
 * Owns in-process generation for active runs and fans out live events.
 * Durable truth lives in EventStore; this layer is transient delivery.
 */
export class RunOrchestrator {
  private readonly live = new EventEmitter();
  private readonly controllers = new Map<string, AbortController>();

  constructor(private readonly store: EventStore) {
    this.live.setMaxListeners(100);
  }

  /**
   * Call once at process start after opening a durable store.
   * Abandoned "running" rows become interrupted; history stays readable.
   */
  recoverAfterRestart(): { interrupted: number } {
    const interrupted = this.store.interruptAbandonedRuns();
    return { interrupted };
  }

  startMessage(
    conversationId: string | undefined,
    body: CreateMessageRequest,
  ): { conversationId: string; userMessageId: string; run: Run } {
    const content = body.content?.trim();
    if (!content) {
      throw new HttpError(400, "content is required");
    }

    const eventCount = clampInt(body.eventCount ?? 12, 1, 200);
    const failAfter =
      body.failAfter === undefined || body.failAfter === null
        ? null
        : clampInt(body.failAfter, 0, eventCount);
    const chunkDelayMs = clampInt(body.chunkDelayMs ?? 40, 0, 2000);

    let conversation = conversationId
      ? this.store.getConversation(conversationId)
      : undefined;
    if (conversationId && !conversation) {
      throw new HttpError(404, "conversation not found");
    }
    if (!conversation) {
      conversation = this.store.createConversation();
    }

    const userMessage = this.store.createUserMessage(conversation.id, content);
    const run = this.store.createRun({
      conversationId: conversation.id,
      userMessageId: userMessage.id,
      targetEventCount: eventCount,
      failAfterSequence: failAfter,
    });

    void this.runGeneration(run.id, {
      eventCount,
      failAfter,
      chunkDelayMs,
    });

    return {
      conversationId: conversation.id,
      userMessageId: userMessage.id,
      run,
    };
  }

  onLiveEvent(runId: string, listener: (event: StreamEvent) => void): () => void {
    const handler = (payload: LiveEventPayload) => {
      if (payload.runId === runId) listener(payload.event);
    };
    this.live.on("event", handler);
    return () => this.live.off("event", handler);
  }

  /**
   * SSE/helper stream: drain persisted history after cursor, then live fan-out.
   * Per-connection sequence dedupe covers replay/live overlap on the wire.
   * Clients still dedupe by sequence as a second line of defence.
   */
  async *streamFromCursor(
    runId: string,
    afterSequence: number,
  ): AsyncGenerator<StreamEvent | { type: "cursor_error"; body: unknown }> {
    const run = this.store.getRun(runId);
    if (!run) {
      throw new HttpError(404, "run not found");
    }

    const latest = this.store.latestSequence(runId);
    if (!Number.isInteger(afterSequence) || afterSequence < 0) {
      yield {
        type: "cursor_error",
        body: {
          error: "cursor_unavailable",
          message: "cursor must be a non-negative integer sequence",
          runId,
          earliestSequence: latest === 0 ? 0 : 1,
          latestSequence: latest,
          status: run.status,
        },
      };
      return;
    }

    if (afterSequence > latest) {
      yield {
        type: "cursor_error",
        body: {
          error: "cursor_unavailable",
          message: `cursor ${afterSequence} is beyond retained history (latest=${latest})`,
          runId,
          earliestSequence: latest === 0 ? 0 : 1,
          latestSequence: latest,
          status: run.status,
        },
      };
      return;
    }

    const seen = new Set<number>();
    const queue: StreamEvent[] = [];
    let wake: (() => void) | null = null;
    let liveEnded = run.status !== "running";

    const push = (event: StreamEvent) => {
      if (seen.has(event.sequence)) return;
      if (event.sequence <= afterSequence) return;
      seen.add(event.sequence);
      queue.push(event);
      wake?.();
    };

    for (const event of this.store.getEventsAfter(runId, afterSequence)) {
      push(event);
    }

    const unsubscribe = this.onLiveEvent(runId, (event) => {
      push(event);
      if (event.type === "status" && event.status && event.status !== "running") {
        liveEnded = true;
        wake?.();
      }
    });

    const fresh = this.store.getRun(runId);
    if (!fresh) {
      unsubscribe();
      throw new HttpError(404, "run not found");
    }
    if (fresh.status !== "running") {
      liveEnded = true;
      for (const event of this.store.getEventsAfter(runId, afterSequence)) {
        push(event);
      }
    }

    try {
      while (true) {
        while (queue.length > 0) {
          const next = queue.shift()!;
          yield next;
          if (next.type === "status" && next.status && next.status !== "running") {
            return;
          }
        }

        if (liveEnded) {
          for (const event of this.store.getEventsAfter(runId, afterSequence)) {
            if (!seen.has(event.sequence)) {
              seen.add(event.sequence);
              yield event;
            }
          }
          return;
        }

        await new Promise<void>((resolve) => {
          wake = resolve;
          if (queue.length > 0 || liveEnded) resolve();
        });
        wake = null;
      }
    } finally {
      unsubscribe();
    }
  }

  private async runGeneration(
    runId: string,
    options: {
      eventCount: number;
      failAfter: number | null;
      chunkDelayMs: number;
    },
  ): Promise<void> {
    const run = this.store.getRun(runId);
    if (!run) return;

    const controller = new AbortController();
    this.controllers.set(runId, controller);

    try {
      for await (const chunk of generateChunks({
        eventCount: options.eventCount,
        failAfter: options.failAfter,
        chunkDelayMs: options.chunkDelayMs,
        signal: controller.signal,
      })) {
        const event = this.store.appendEvent({
          runId,
          conversationId: run.conversationId,
          type: "chunk",
          text: chunk.text,
        });
        if (!event) return;
        this.emitLive(runId, event);
      }

      this.finish(runId, run.conversationId, "completed", null);
    } catch (err) {
      if (isAbortError(err)) return;

      const message =
        err instanceof GeneratorFailure
          ? err.message
          : err instanceof Error
            ? err.message
            : "unknown generator error";

      this.finish(runId, run.conversationId, "failed", message);
    } finally {
      this.controllers.delete(runId);
    }
  }

  /**
   * Append terminal status event while still running, then flip the run row.
   * Failed runs never transition to completed afterward.
   */
  private finish(
    runId: string,
    conversationId: string,
    status: "completed" | "failed",
    errorMessage: string | null,
  ): void {
    const current = this.store.getRun(runId);
    if (!current || current.status !== "running") return;

    const statusEvent = this.store.appendEvent({
      runId,
      conversationId,
      type: "status",
      status,
      text: errorMessage ?? undefined,
    });
    this.store.updateRunStatus(runId, status, errorMessage);
    if (statusEvent) this.emitLive(runId, statusEvent);
  }

  private emitLive(runId: string, event: StreamEvent): void {
    this.live.emit("event", { runId, event } satisfies LiveEventPayload);
  }
}

export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "HttpError";
  }
}

function clampInt(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, Math.trunc(value)));
}

function isAbortError(err: unknown): boolean {
  return (
    (err instanceof DOMException && err.name === "AbortError") ||
    (err instanceof Error && err.name === "AbortError")
  );
}
