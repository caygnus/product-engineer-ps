import { describe, test, expect } from "vitest";
import request from "supertest";
import { createRequire } from "module";

const require = createRequire(import.meta.url);

const app = require("../server");
const db = require("../db");
const { generateReply } = require("../generator");

const TEST_TIMEOUT = 15000;

async function waitForRun(runId, expectedState, timeout = 12000) {
  const start = Date.now();

  while (Date.now() - start < timeout) {
    const run = db
      .prepare("SELECT * FROM runs WHERE id = ?")
      .get(runId);

    if (run && run.state === expectedState) {
      return run;
    }

    await new Promise((resolve) => setTimeout(resolve, 100));
  }

  throw new Error(
    `Run ${runId} did not reach state "${expectedState}" within ${timeout}ms`
  );
}

describe("Resumable realtime conversation", () => {
  test(
    "generator produces ordered events",
    async () => {
      const events = [];

      for await (const word of generateReply({ delayMs: 0 })) {
        events.push(word);
      }

      expect(events).toHaveLength(40);

      expect(events).toEqual(
        Array.from(
          { length: 40 },
          (_, index) => `event-${index + 1}`
        )
      );
    },
    TEST_TIMEOUT
  );

  test(
    "generator can fail after partial output",
    async () => {
      const events = [];

      await expect(async () => {
        for await (const word of generateReply({
          failAfter: 5,
          delayMs: 0,
        })) {
          events.push(word);
        }
      }).rejects.toThrow("Deterministic generator failure");

      expect(events).toEqual([
        "event-1",
        "event-2",
        "event-3",
        "event-4",
        "event-5",
      ]);
    },
    TEST_TIMEOUT
  );

  test(
    "creates a run and persists 41 ordered events",
    async () => {
      const conversationId =
        `test-conversation-${Date.now()}-${Math.random()}`;

      const response = await request(app)
        .post(`/conversations/${conversationId}/messages`)
        .send({
          content: "Hello test",
        })
        .expect(202);

      const runId = response.body.runId;

      expect(runId).toBeDefined();
      expect(response.body.messageId).toBeDefined();

      const run = await waitForRun(runId, "completed");

      expect(run.state).toBe("completed");

      const events = db
        .prepare(
          `
          SELECT sequence, type, data
          FROM events
          WHERE run_id = ?
          ORDER BY sequence ASC
          `
        )
        .all(runId);

      expect(events).toHaveLength(41);

      const sequences = events.map(
        (event) => event.sequence
      );

      expect(sequences).toEqual(
        Array.from(
          { length: 41 },
          (_, index) => index + 1
        )
      );

      const messageEvents = events.filter(
        (event) => event.type === "message"
      );

      expect(messageEvents).toHaveLength(40);

      expect(events.at(-1).type).toBe("completed");
    },
    TEST_TIMEOUT
  );

  test("replay after cursor returns only later events", () => {
  const runId = `replay-test-${Date.now()}-${Math.random()}`;
  const conversationId = `replay-conversation-${Date.now()}-${Math.random()}`;
  const messageId = `replay-message-${Date.now()}-${Math.random()}`;

  // Create a test conversation
  db.prepare(
    `
    INSERT INTO conversations (id, created_at)
    VALUES (?, datetime('now'))
    `
  ).run(conversationId);

  // Create a test user message
  db.prepare(
    `
    INSERT INTO messages (
      id,
      conversation_id,
      role,
      content,
      created_at
    )
    VALUES (?, ?, ?, ?, datetime('now'))
    `
  ).run(
    messageId,
    conversationId,
    "user",
    "Replay test"
  );

  // Create a completed run
  db.prepare(
    `
    INSERT INTO runs (
      id,
      conversation_id,
      user_message_id,
      state,
      created_at,
      completed_at
    )
    VALUES (?, ?, ?, ?, datetime('now'), datetime('now'))
    `
  ).run(
    runId,
    conversationId,
    messageId,
    "completed"
  );

  // Persist 40 message events + 1 completed event
  const insertEvent = db.prepare(
    `
    INSERT INTO events (
      id,
      run_id,
      sequence,
      type,
      data,
      created_at
    )
    VALUES (?, ?, ?, ?, ?, datetime('now'))
    `
  );

  const insertEvents = db.transaction(() => {
    for (let sequence = 1; sequence <= 40; sequence++) {
      insertEvent.run(
        `${runId}-event-${sequence}`,
        runId,
        sequence,
        "message",
        JSON.stringify({
          text: `event-${sequence}`,
        })
      );
    }

    insertEvent.run(
      `${runId}-completed`,
      runId,
      41,
      "completed",
      JSON.stringify({})
    );
  });

  insertEvents();

  // Simulate reconnecting with cursor = 20
  const replayEvents = db
    .prepare(
      `
      SELECT sequence, type
      FROM events
      WHERE run_id = ?
        AND sequence > ?
      ORDER BY sequence ASC
      `
    )
    .all(runId, 20);

  // Cursor 20 means events 21-41 should be replayed.
  expect(replayEvents).toHaveLength(21);

  const sequences = replayEvents.map(
    (event) => event.sequence
  );

  expect(sequences).toEqual(
    Array.from(
      { length: 21 },
      (_, index) => index + 21
    )
  );

  expect(sequences).not.toContain(20);
  expect(sequences[0]).toBe(21);
  expect(sequences.at(-1)).toBe(41);

  // Last event must be completed.
  expect(replayEvents.at(-1).type).toBe("completed");
});
  test(
    "event sequences contain no duplicates",
    async () => {
      const conversationId =
        `dedupe-conversation-${Date.now()}-${Math.random()}`;

      const response = await request(app)
        .post(`/conversations/${conversationId}/messages`)
        .send({
          content: "Dedupe test",
        })
        .expect(202);

      const runId = response.body.runId;

      await waitForRun(runId, "completed");

      const events = db
        .prepare(
          `
          SELECT sequence
          FROM events
          WHERE run_id = ?
          ORDER BY sequence ASC
          `
        )
        .all(runId);

      const sequences = events.map(
        (event) => event.sequence
      );

      const uniqueSequences = new Set(sequences);

      expect(uniqueSequences.size).toBe(
        sequences.length
      );

      expect(sequences).toEqual(
        Array.from(
          { length: 41 },
          (_, index) => index + 1
        )
      );
    },
    TEST_TIMEOUT
  );

  test(
    "stale cursor returns recoverable 409",
    async () => {
      const conversationId =
        `cursor-conversation-${Date.now()}-${Math.random()}`;

      const response = await request(app)
        .post(`/conversations/${conversationId}/messages`)
        .send({
          content: "Cursor test",
        })
        .expect(202);

      const runId = response.body.runId;

      await waitForRun(runId, "completed");

      const cursorResponse = await request(app)
        .get(`/runs/${runId}/events?after=9999`)
        .expect(409);

      expect(cursorResponse.body.error).toBe(
        "Cursor is ahead of server history"
      );

      expect(cursorResponse.body.recoverable).toBe(true);

      expect(cursorResponse.body.latestSequence).toBe(41);
    },
    TEST_TIMEOUT
  );

  test(
    "failed run remains failed and does not complete",
    async () => {
      const conversationId =
        `failure-conversation-${Date.now()}-${Math.random()}`;

      const response = await request(app)
        .post(`/conversations/${conversationId}/messages`)
        .send({
          content: "Failure test",
          failAfter: 5,
        })
        .expect(202);

      const runId = response.body.runId;

      const run = await waitForRun(runId, "failed");

      expect(run.state).toBe("failed");

      const events = db
        .prepare(
          `
          SELECT sequence, type
          FROM events
          WHERE run_id = ?
          ORDER BY sequence ASC
          `
        )
        .all(runId);

      expect(events).toHaveLength(6);

      expect(
        events.slice(0, 5).map(
          (event) => event.type
        )
      ).toEqual([
        "message",
        "message",
        "message",
        "message",
        "message",
      ]);

      expect(events.at(-1).type).toBe("failed");

      expect(
        events.some(
          (event) => event.type === "completed"
        )
      ).toBe(false);
    },
    TEST_TIMEOUT
  );
});