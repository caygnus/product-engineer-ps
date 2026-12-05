import Database from "better-sqlite3";
import { randomUUID } from "node:crypto";
import type {
  Conversation,
  Run,
  RunStatus,
  StreamEvent,
  UserMessage,
} from "../shared/types.js";

export type StoreOptions = {
  /** ":memory:" or a filesystem path. */
  path?: string;
};

/**
 * Durable event log + run state.
 * Ordering is owned here: sequence is assigned atomically per run.
 */
export class EventStore {
  readonly db: Database.Database;

  constructor(options: StoreOptions = {}) {
    this.db = new Database(options.path ?? ":memory:");
    this.db.pragma("journal_mode = WAL");
    this.db.pragma("foreign_keys = ON");
    this.migrate();
  }

  private migrate(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS conversations (
        id TEXT PRIMARY KEY,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS user_messages (
        id TEXT PRIMARY KEY,
        conversation_id TEXT NOT NULL REFERENCES conversations(id),
        content TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS runs (
        id TEXT PRIMARY KEY,
        conversation_id TEXT NOT NULL REFERENCES conversations(id),
        user_message_id TEXT NOT NULL REFERENCES user_messages(id),
        status TEXT NOT NULL,
        fail_after_sequence INTEGER,
        target_event_count INTEGER NOT NULL,
        error_message TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS events (
        id TEXT PRIMARY KEY,
        run_id TEXT NOT NULL REFERENCES runs(id),
        conversation_id TEXT NOT NULL,
        sequence INTEGER NOT NULL,
        type TEXT NOT NULL,
        text TEXT,
        status TEXT,
        created_at TEXT NOT NULL,
        UNIQUE(run_id, sequence)
      );

      CREATE INDEX IF NOT EXISTS idx_events_run_seq ON events(run_id, sequence);
    `);
  }

  close(): void {
    this.db.close();
  }

  createConversation(): Conversation {
    const conversation: Conversation = {
      id: randomUUID(),
      createdAt: now(),
    };
    this.db
      .prepare(
        `INSERT INTO conversations (id, created_at) VALUES (@id, @createdAt)`,
      )
      .run(conversation);
    return conversation;
  }

  getConversation(id: string): Conversation | undefined {
    const row = this.db
      .prepare(`SELECT id, created_at AS createdAt FROM conversations WHERE id = ?`)
      .get(id) as Conversation | undefined;
    return row;
  }

  createUserMessage(conversationId: string, content: string): UserMessage {
    const message: UserMessage = {
      id: randomUUID(),
      conversationId,
      content,
      createdAt: now(),
    };
    this.db
      .prepare(
        `INSERT INTO user_messages (id, conversation_id, content, created_at)
         VALUES (@id, @conversationId, @content, @createdAt)`,
      )
      .run(message);
    return message;
  }

  getUserMessage(id: string): UserMessage | undefined {
    return this.db
      .prepare(
        `SELECT id, conversation_id AS conversationId, content, created_at AS createdAt
         FROM user_messages WHERE id = ?`,
      )
      .get(id) as UserMessage | undefined;
  }

  createRun(input: {
    conversationId: string;
    userMessageId: string;
    targetEventCount: number;
    failAfterSequence: number | null;
  }): Run {
    const run: Run = {
      id: randomUUID(),
      conversationId: input.conversationId,
      userMessageId: input.userMessageId,
      status: "running",
      failAfterSequence: input.failAfterSequence,
      targetEventCount: input.targetEventCount,
      errorMessage: null,
      createdAt: now(),
      updatedAt: now(),
    };
    this.db
      .prepare(
        `INSERT INTO runs (
           id, conversation_id, user_message_id, status,
           fail_after_sequence, target_event_count, error_message,
           created_at, updated_at
         ) VALUES (
           @id, @conversationId, @userMessageId, @status,
           @failAfterSequence, @targetEventCount, @errorMessage,
           @createdAt, @updatedAt
         )`,
      )
      .run(run);
    return run;
  }

  getRun(id: string): Run | undefined {
    const row = this.db
      .prepare(
        `SELECT
           id,
           conversation_id AS conversationId,
           user_message_id AS userMessageId,
           status,
           fail_after_sequence AS failAfterSequence,
           target_event_count AS targetEventCount,
           error_message AS errorMessage,
           created_at AS createdAt,
           updated_at AS updatedAt
         FROM runs WHERE id = ?`,
      )
      .get(id) as Run | undefined;
    return row;
  }

  updateRunStatus(
    runId: string,
    status: RunStatus,
    errorMessage: string | null = null,
  ): Run {
    const updatedAt = now();
    this.db
      .prepare(
        `UPDATE runs
         SET status = ?, error_message = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(status, errorMessage, updatedAt, runId);
    const run = this.getRun(runId);
    if (!run) throw new Error(`run not found: ${runId}`);
    return run;
  }

  /**
   * Atomically append the next sequence for a run.
   * Returns null if the run is no longer running (terminal).
   */
  appendEvent(input: {
    runId: string;
    conversationId: string;
    type: "chunk" | "status";
    text?: string;
    status?: RunStatus;
  }): StreamEvent | null {
    const append = this.db.transaction(() => {
      const run = this.getRun(input.runId);
      if (!run) throw new Error(`run not found: ${input.runId}`);
      if (run.status !== "running") return null;

      const latest = this.db
        .prepare(
          `SELECT COALESCE(MAX(sequence), 0) AS maxSeq FROM events WHERE run_id = ?`,
        )
        .get(input.runId) as { maxSeq: number };

      const event: StreamEvent = {
        id: randomUUID(),
        runId: input.runId,
        conversationId: input.conversationId,
        sequence: latest.maxSeq + 1,
        type: input.type,
        text: input.text,
        status: input.status,
        createdAt: now(),
      };

      this.db
        .prepare(
          `INSERT INTO events (
             id, run_id, conversation_id, sequence, type, text, status, created_at
           ) VALUES (
             @id, @runId, @conversationId, @sequence, @type, @text, @status, @createdAt
           )`,
        )
        .run(event);

      return event;
    });

    return append();
  }

  latestSequence(runId: string): number {
    const row = this.db
      .prepare(
        `SELECT COALESCE(MAX(sequence), 0) AS maxSeq FROM events WHERE run_id = ?`,
      )
      .get(runId) as { maxSeq: number };
    return row.maxSeq;
  }

  getEventsAfter(runId: string, afterSequence: number): StreamEvent[] {
    return this.db
      .prepare(
        `SELECT
           id,
           run_id AS runId,
           conversation_id AS conversationId,
           sequence,
           type,
           text,
           status,
           created_at AS createdAt
         FROM events
         WHERE run_id = ? AND sequence > ?
         ORDER BY sequence ASC`,
      )
      .all(runId, afterSequence) as StreamEvent[];
  }

  getAllEvents(runId: string): StreamEvent[] {
    return this.getEventsAfter(runId, 0);
  }

  /**
   * On process boot: any still-"running" rows were abandoned mid-generation.
   * Append an interrupted status event, then flip the run row.
   * Persisted chunk history is left intact; generation does not resume.
   */
  interruptAbandonedRuns(): number {
    const running = this.listRunningRunIds();
    const ts = now();
    const interruptOne = this.db.transaction((runId: string) => {
      const run = this.getRun(runId);
      if (!run || run.status !== "running") return;

      const latest = this.latestSequence(runId);
      this.db
        .prepare(
          `INSERT INTO events (
             id, run_id, conversation_id, sequence, type, text, status, created_at
           ) VALUES (?, ?, ?, ?, 'status', ?, 'interrupted', ?)`,
        )
        .run(
          randomUUID(),
          runId,
          run.conversationId,
          latest + 1,
          "service restarted while run was in progress",
          ts,
        );

      this.db
        .prepare(
          `UPDATE runs
           SET status = 'interrupted',
               error_message = COALESCE(error_message, 'service restarted while run was in progress'),
               updated_at = ?
           WHERE id = ? AND status = 'running'`,
        )
        .run(ts, runId);
    });

    for (const runId of running) interruptOne(runId);
    return running.length;
  }

  listRunningRunIds(): string[] {
    return (
      this.db
        .prepare(`SELECT id FROM runs WHERE status = 'running'`)
        .all() as Array<{ id: string }>
    ).map((r) => r.id);
  }
}

function now(): string {
  return new Date().toISOString();
}
