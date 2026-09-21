const express = require("express");
const cors = require("cors");
const crypto = require("crypto");

const db = require("./db");
const { generateReply } = require("./generator");

const app = express();
const PORT = 3000;

app.use(cors());
app.use(express.json());

/*
  In-memory subscribers are only for active connections.
  The actual event history is stored permanently in SQLite.
*/
const subscribers = new Map();

/*
  When the server restarts, an in-progress run cannot safely
  continue from the old generator. Mark it as interrupted.
  Its already-persisted event history remains available.
*/
db.prepare(`
  UPDATE runs
  SET state = 'failed',
      completed_at = datetime('now')
  WHERE state = 'running'
`).run();

function now() {
  return new Date().toISOString();
}

function addEvent(runId, type, data) {
  const lastEvent = db
    .prepare(`
      SELECT sequence
      FROM events
      WHERE run_id = ?
      ORDER BY sequence DESC
      LIMIT 1
    `)
    .get(runId);

  const sequence = lastEvent ? lastEvent.sequence + 1 : 1;

  const eventId = crypto.randomUUID();

  db.prepare(`
    INSERT INTO events
      (id, run_id, sequence, type, data, created_at)
    VALUES
      (?, ?, ?, ?, ?, ?)
  `).run(
    eventId,
    runId,
    sequence,
    type,
    JSON.stringify(data),
    now()
  );

  const event = {
    id: eventId,
    runId,
    sequence,
    type,
    data,
  };

  broadcast(runId, event);

  return event;
}

function broadcast(runId, event) {
  const clients = subscribers.get(runId);

  if (!clients) {
    return;
  }

  for (const client of clients) {
    client.queue.push(event);
    flushClient(client);
  }
}

function sendSSE(res, event) {
  res.write(`id: ${event.id}\n`);
  res.write(`event: ${event.type}\n`);
  res.write(`data: ${JSON.stringify(event)}\n\n`);
}

function flushClient(client) {
  while (client.queue.length > 0) {
    const event = client.queue.shift();

    if (event.sequence <= client.lastSentSequence) {
      continue;
    }

    sendSSE(client.res, event);
    client.lastSentSequence = event.sequence;
  }
}

/*
  Create a conversation and submit a user message.
*/
app.post("/conversations/:conversationId/messages", (req, res) => {
  const conversationId = req.params.conversationId;
  const content = req.body.content;

  if (!content || typeof content !== "string") {
    return res.status(400).json({
      error: "content is required",
    });
  }

  const existingConversation = db
    .prepare(`
      SELECT id
      FROM conversations
      WHERE id = ?
    `)
    .get(conversationId);

  if (!existingConversation) {
    db.prepare(`
      INSERT INTO conversations (id, created_at)
      VALUES (?, ?)
    `).run(conversationId, now());
  }

  const messageId = crypto.randomUUID();
  const runId = crypto.randomUUID();

  db.prepare(`
    INSERT INTO messages
      (id, conversation_id, role, content, created_at)
    VALUES
      (?, ?, ?, ?, ?)
  `).run(
    messageId,
    conversationId,
    "user",
    content,
    now()
  );

  db.prepare(`
    INSERT INTO runs
      (id, conversation_id, user_message_id, state, created_at)
    VALUES
      (?, ?, ?, ?, ?)
  `).run(
    runId,
    conversationId,
    messageId,
    "running",
    now()
  );

  /*
    Start generation asynchronously.
    The HTTP request returns immediately.
  */
  generateRun(runId, {
  failAfter:
    Number.isInteger(req.body.failAfter)
      ? req.body.failAfter
      : null,
});

  res.status(202).json({
    conversationId,
    messageId,
    runId,
    state: "running",
  });
});

/*
  Generate and persist the reply.
*/
async function generateRun(runId, options = {}) {
  try {
    for await (const word of generateReply(options)) {
      addEvent(runId, "message", {
        text: word,
      });
    }

    db.prepare(`
      UPDATE runs
      SET state = 'completed',
          completed_at = ?
      WHERE id = ?
        AND state = 'running'
    `).run(now(), runId);

    addEvent(runId, "completed", {
      state: "completed",
    });
  } catch (error) {
    /*
      Important:
      A failed run can never later become completed.
    */
    db.prepare(`
      UPDATE runs
      SET state = 'failed',
          completed_at = ?
      WHERE id = ?
        AND state = 'running'
    `).run(now(), runId);

    addEvent(runId, "failed", {
      state: "failed",
      error: error.message,
    });
  }
}

/*
  SSE endpoint.

  ?after=<sequence>

  Example:
  /runs/<runId>/events?after=5

  Means:
  "Give me everything after event 5."
*/
app.get("/runs/:runId/events", (req, res) => {
  const runId = req.params.runId;
  const after = Number(req.query.after || 0);

  if (!Number.isInteger(after) || after < 0) {
    return res.status(400).json({
      error: "Invalid cursor",
      recoverable: true,
    });
  }

  const run = db
    .prepare(`
      SELECT *
      FROM runs
      WHERE id = ?
    `)
    .get(runId);

  if (!run) {
    return res.status(404).json({
      error: "Run not found",
      recoverable: true,
    });
  }

  const latest = db
    .prepare(`
      SELECT MAX(sequence) AS maxSequence
      FROM events
      WHERE run_id = ?
    `)
    .get(runId);

  const maxSequence = latest.maxSequence || 0;

  if (after > maxSequence) {
    return res.status(409).json({
      error: "Cursor is ahead of server history",
      recoverable: true,
      latestSequence: maxSequence,
    });
  }

  res.writeHead(200, {
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache",
    Connection: "keep-alive",
  });

  /*
    Subscribe BEFORE replaying.

    This is important because new events may arrive while
    old events are being replayed.
  */
  const client = {
    res,
    queue: [],
    lastSentSequence: after,
  };

  if (!subscribers.has(runId)) {
    subscribers.set(runId, new Set());
  }

  subscribers.get(runId).add(client);

  /*
    Replay persisted events.
  */
  const replayEvents = db
    .prepare(`
      SELECT *
      FROM events
      WHERE run_id = ?
        AND sequence > ?
      ORDER BY sequence ASC
    `)
    .all(runId, after);

  for (const row of replayEvents) {
    const event = {
      id: row.id,
      runId: row.run_id,
      sequence: row.sequence,
      type: row.type,
      data: JSON.parse(row.data),
    };

    if (event.sequence > client.lastSentSequence) {
      sendSSE(res, event);
      client.lastSentSequence = event.sequence;
    }
  }

  /*
    Flush events that arrived during replay.
    The sequence check prevents replay/live duplicates.
  */
  flushClient(client);

  req.on("close", () => {
    const clients = subscribers.get(runId);

    if (clients) {
      clients.delete(client);

      if (clients.size === 0) {
        subscribers.delete(runId);
      }
    }
  });
});

/*
  Get current run state.
*/
app.get("/runs/:runId", (req, res) => {
  const run = db
    .prepare(`
      SELECT *
      FROM runs
      WHERE id = ?
    `)
    .get(req.params.runId);

  if (!run) {
    return res.status(404).json({
      error: "Run not found",
    });
  }

  const latest = db
    .prepare(`
      SELECT MAX(sequence) AS latestSequence
      FROM events
      WHERE run_id = ?
    `)
    .get(req.params.runId);

  res.json({
    runId: run.id,
    conversationId: run.conversation_id,
    userMessageId: run.user_message_id,
    state: run.state,
    latestSequence: latest.latestSequence || 0,
  });
});

app.get("/health", (req, res) => {
  res.json({
    status: "ok",
  });
});

if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`Server running at http://localhost:${PORT}`);
  });
}

module.exports = app;