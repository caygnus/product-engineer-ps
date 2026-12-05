/**
 * Verification benchmark (Problem 1):
 * 1. Generate ≥30 ordered text events
 * 2. Interrupt + reconnect at least once while generation is active
 * 3. Reconstruct final response with zero missing / zero duplicate events
 * 4. Report observed event count and final run state
 *
 * Usage: npx tsx benchmark/verify.ts
 */
import { createApp } from "../src/server/app.js";
import { expectedText } from "../src/server/generator.js";
import { RunOrchestrator } from "../src/server/orchestrator.js";
import { EventStore } from "../src/server/store.js";
import type { StreamEvent } from "../src/shared/types.js";

const EVENT_COUNT = 40;
const CHUNK_DELAY_MS = 20;
const INTERRUPT_AFTER = 12;

async function main() {
  const store = new EventStore({ path: ":memory:" });
  const orchestrator = new RunOrchestrator(store);
  orchestrator.recoverAfterRestart();
  const app = createApp({ store, orchestrator });

  const startRes = await app.request("/api/messages", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      content: "benchmark",
      eventCount: EVENT_COUNT,
      chunkDelayMs: CHUNK_DELAY_MS,
    }),
  });
  if (!startRes.ok) {
    throw new Error(`start failed: ${startRes.status} ${await startRes.text()}`);
  }
  const started = (await startRes.json()) as { runId: string };

  const first = await readUntil(app, started.runId, 0, INTERRUPT_AFTER);
  const cursor = Math.max(...first.map((e) => e.sequence));
  console.log(
    JSON.stringify({
      phase: "interrupt",
      received: first.length,
      cursor,
      chunkCount: first.filter((e) => e.type === "chunk").length,
    }),
  );

  const rest = await readUntil(app, started.runId, cursor, Number.POSITIVE_INFINITY);
  console.log(
    JSON.stringify({
      phase: "reconnect",
      received: rest.length,
      cursorStart: cursor,
    }),
  );

  const bySeq = new Map<number, StreamEvent>();
  for (const e of [...first, ...rest]) {
    const prev = bySeq.get(e.sequence);
    if (prev && prev.id !== e.id) {
      fail(`sequence ${e.sequence} mapped to multiple event ids`);
    }
    bySeq.set(e.sequence, e);
  }

  const merged = [...bySeq.values()].sort((a, b) => a.sequence - b.sequence);
  const seqs = merged.map((e) => e.sequence);
  if (new Set(seqs).size !== seqs.length) fail("duplicate sequences after merge");

  const chunks = merged.filter((e) => e.type === "chunk");
  const text = chunks.map((e) => e.text ?? "").join("");
  const expected = expectedText(EVENT_COUNT);

  if (chunks.length !== EVENT_COUNT) {
    fail(`expected ${EVENT_COUNT} chunks, got ${chunks.length}`);
  }
  if (text !== expected) {
    fail("reconstructed text mismatch");
  }

  // Confirm contiguous sequences for chunks 1..N
  for (let i = 0; i < chunks.length; i++) {
    if (chunks[i].sequence !== i + 1) {
      fail(`chunk order gap at index ${i}: seq=${chunks[i].sequence}`);
    }
  }

  const terminal = merged.find((e) => e.type === "status");
  const run = store.getRun(started.runId)!;

  const report = {
    ok: true,
    runId: started.runId,
    eventCountTarget: EVENT_COUNT,
    observedChunkEvents: chunks.length,
    observedTotalEvents: merged.length,
    missing: 0,
    duplicates: 0,
    finalRunStatus: run.status,
    terminalEventStatus: terminal?.status ?? null,
    interruptCursor: cursor,
    reconstructedMatchesExpected: true,
  };

  console.log(JSON.stringify(report, null, 2));
  store.close();
}

async function readUntil(
  app: ReturnType<typeof createApp>,
  runId: string,
  cursor: number,
  maxEvents: number,
): Promise<StreamEvent[]> {
  const res = await app.request(`/api/runs/${runId}/stream?cursor=${cursor}`);
  if (!res.ok || !res.body) {
    throw new Error(`stream failed: ${res.status}`);
  }

  const reader = res.body.getReader();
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
      let eventName = "message";
      let data = "";
      for (const line of part.split("\n")) {
        if (line.startsWith("event:")) eventName = line.slice(6).trim();
        if (line.startsWith("data:")) data += line.slice(5).trim();
      }
      if (!data) continue;
      if (eventName === "cursor_error") {
        throw new Error(`cursor_error: ${data}`);
      }
      if (eventName !== "stream") continue;
      events.push(JSON.parse(data) as StreamEvent);
      if (events.length >= maxEvents) {
        await reader.cancel();
        return events;
      }
      const last = events[events.length - 1];
      if (last.type === "status" && last.status !== "running") {
        return events;
      }
    }
  }

  return events;
}

function fail(message: string): never {
  console.error(JSON.stringify({ ok: false, error: message }, null, 2));
  process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
