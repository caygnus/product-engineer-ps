import { afterEach, describe, expect, it } from "vitest";
import { createApp } from "../src/server/app.js";
import { expectedText } from "../src/server/generator.js";
import { RunOrchestrator } from "../src/server/orchestrator.js";
import { EventStore } from "../src/server/store.js";
import type { StreamEvent } from "../src/shared/types.js";

function setup() {
  const store = new EventStore({ path: ":memory:" });
  const orchestrator = new RunOrchestrator(store);
  orchestrator.recoverAfterRestart();
  const app = createApp({ store, orchestrator });
  return { store, orchestrator, app };
}

async function startRun(
  app: ReturnType<typeof createApp>,
  body: Record<string, unknown>,
) {
  const res = await app.request("/api/messages", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  expect(res.status).toBe(201);
  return (await res.json()) as {
    conversationId: string;
    userMessageId: string;
    runId: string;
    status: string;
  };
}

async function collectStream(
  app: ReturnType<typeof createApp>,
  runId: string,
  cursor: number,
  opts: { maxEvents?: number; abortAfter?: number } = {},
): Promise<StreamEvent[]> {
  const res = await app.request(
    `/api/runs/${runId}/stream?cursor=${cursor}`,
  );
  expect(res.status).toBe(200);
  expect(res.headers.get("content-type")).toContain("text/event-stream");

  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  const events: StreamEvent[] = [];

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const parts = buffer.split("\n\n");
    buffer = parts.pop() ?? "";

    for (const part of parts) {
      const lines = part.split("\n");
      let eventName = "message";
      let data = "";
      for (const line of lines) {
        if (line.startsWith("event:")) eventName = line.slice(6).trim();
        if (line.startsWith("data:")) data += line.slice(5).trim();
      }
      if (!data) continue;
      if (eventName === "cursor_error") {
        throw Object.assign(new Error("cursor_error"), {
          body: JSON.parse(data),
        });
      }
      if (eventName === "stream") {
        events.push(JSON.parse(data) as StreamEvent);
        if (opts.abortAfter !== undefined && events.length >= opts.abortAfter) {
          await reader.cancel();
          return events;
        }
        if (
          opts.maxEvents !== undefined &&
          events.length >= opts.maxEvents
        ) {
          return events;
        }
      }
    }
  }

  return events;
}

function chunksOnly(events: StreamEvent[]): StreamEvent[] {
  return events.filter((e) => e.type === "chunk");
}

function assemble(events: StreamEvent[]): string {
  return chunksOnly(events)
    .sort((a, b) => a.sequence - b.sequence)
    .map((e) => e.text ?? "")
    .join("");
}

describe("resumable realtime protocol", () => {
  const handles: Array<{ store: EventStore }> = [];

  afterEach(() => {
    while (handles.length) handles.pop()!.store.close();
  });

  it("delivers ordered live events and completes", async () => {
    const ctx = setup();
    handles.push(ctx);

    const started = await startRun(ctx.app, {
      content: "hello",
      eventCount: 8,
      chunkDelayMs: 5,
    });

    const events = await collectStream(ctx.app, started.runId, 0);
    const chunks = chunksOnly(events);
    expect(chunks.map((e) => e.sequence)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(assemble(events)).toBe(expectedText(8));
    expect(events.at(-1)?.type).toBe("status");
    expect(events.at(-1)?.status).toBe("completed");

    const snap = await ctx.app.request(`/api/runs/${started.runId}`);
    const body = await snap.json();
    expect(body.run.status).toBe("completed");
  });

  it("replays missed events after a cursor", async () => {
    const ctx = setup();
    handles.push(ctx);

    const started = await startRun(ctx.app, {
      content: "hello",
      eventCount: 10,
      chunkDelayMs: 8,
    });

    const first = await collectStream(ctx.app, started.runId, 0, {
      abortAfter: 4,
    });
    expect(chunksOnly(first).length).toBeGreaterThanOrEqual(3);
    const cursor = Math.max(...first.map((e) => e.sequence));

    const rest = await collectStream(ctx.app, started.runId, cursor);
    const merged = new Map<number, StreamEvent>();
    for (const e of [...first, ...rest]) merged.set(e.sequence, e);
    const all = [...merged.values()].sort((a, b) => a.sequence - b.sequence);

    expect(chunksOnly(all)).toHaveLength(10);
    expect(assemble(all)).toBe(expectedText(10));
    expect(all.at(-1)?.status).toBe("completed");
  });

  it("dedupes when replay and live overlap", async () => {
    const ctx = setup();
    handles.push(ctx);

    const started = await startRun(ctx.app, {
      content: "overlap",
      eventCount: 20,
      chunkDelayMs: 15,
    });

    // Let a few events persist.
    await new Promise((r) => setTimeout(r, 60));
    const cursor = Math.max(0, ctx.store.latestSequence(started.runId) - 2);

    const events = await collectStream(ctx.app, started.runId, cursor);
    const seqs = events.map((e) => e.sequence);
    expect(seqs).toEqual([...seqs].sort((a, b) => a - b));
    expect(new Set(seqs).size).toBe(seqs.length);

    // Full reconstruction from 0 via store must match expected text.
    const all = ctx.store.getAllEvents(started.runId);
    // Wait until terminal.
    const deadline = Date.now() + 5000;
    while (Date.now() < deadline) {
      const run = ctx.store.getRun(started.runId)!;
      if (run.status !== "running") break;
      await new Promise((r) => setTimeout(r, 20));
    }
    const finalEvents = ctx.store.getAllEvents(started.runId);
    expect(assemble(finalEvents)).toBe(expectedText(20));
    expect(finalEvents.filter((e) => e.type === "chunk")).toHaveLength(20);
    void all;
  });

  it("marks generator failure and keeps history inspectable", async () => {
    const ctx = setup();
    handles.push(ctx);

    const started = await startRun(ctx.app, {
      content: "fail please",
      eventCount: 12,
      failAfter: 5,
      chunkDelayMs: 5,
    });

    const events = await collectStream(ctx.app, started.runId, 0);
    expect(chunksOnly(events)).toHaveLength(5);
    expect(events.at(-1)?.status).toBe("failed");

    const run = ctx.store.getRun(started.runId)!;
    expect(run.status).toBe("failed");
    expect(run.status).not.toBe("completed");
    expect(ctx.store.getAllEvents(started.runId).length).toBeGreaterThan(0);
  });

  it("recovers durable state after service restart semantics", async () => {
    const { mkdtempSync, rmSync } = await import("node:fs");
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");
    const dir = mkdtempSync(join(tmpdir(), "caygnus-ps-"));
    const path = join(dir, "events.sqlite");

    try {
      // Seed a mid-flight run without a live generator (process-death simulation).
      const store1 = new EventStore({ path });
      const conversation = store1.createConversation();
      const userMessage = store1.createUserMessage(conversation.id, "restart");
      const run = store1.createRun({
        conversationId: conversation.id,
        userMessageId: userMessage.id,
        targetEventCount: 30,
        failAfterSequence: null,
      });
      for (let i = 0; i < 7; i++) {
        store1.appendEvent({
          runId: run.id,
          conversationId: conversation.id,
          type: "chunk",
          text: `chunk-${i + 1} `,
        });
      }
      expect(store1.getRun(run.id)?.status).toBe("running");
      const persistedBefore = store1.latestSequence(run.id);
      store1.close();

      const store2 = new EventStore({ path });
      const orch2 = new RunOrchestrator(store2);
      const recovery = orch2.recoverAfterRestart();
      expect(recovery.interrupted).toBe(1);

      const recovered = store2.getRun(run.id)!;
      expect(recovered.status).toBe("interrupted");
      expect(chunksOnly(store2.getAllEvents(run.id))).toHaveLength(persistedBefore);

      const app2 = createApp({ store: store2, orchestrator: orch2 });
      const events = await collectStream(app2, run.id, 0);
      expect(chunksOnly(events)).toHaveLength(persistedBefore);
      expect(events.at(-1)?.status).toBe("interrupted");

      const snap = await (await app2.request(`/api/runs/${run.id}`)).json();
      expect(snap.run.status).toBe("interrupted");
      store2.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("returns explicit error for stale/future cursor", async () => {
    const ctx = setup();
    handles.push(ctx);

    const started = await startRun(ctx.app, {
      content: "cursor",
      eventCount: 5,
      chunkDelayMs: 5,
    });
    await collectStream(ctx.app, started.runId, 0);

    const latest = ctx.store.latestSequence(started.runId);
    await expect(
      collectStream(ctx.app, started.runId, latest + 10),
    ).rejects.toMatchObject({
      message: "cursor_error",
      body: { error: "cursor_unavailable" },
    });
  });
});
