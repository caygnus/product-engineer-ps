import { useEffect, useRef, useState } from "react";
import type {
  ConnectionState,
  CreateMessageResponse,
  StreamEvent,
} from "../shared/types";
import { assembleText, ResumableStreamClient } from "./streamClient";

export function App() {
  const [content, setContent] = useState("Tell me a short story.");
  const [eventCount, setEventCount] = useState(40);
  const [failAfter, setFailAfter] = useState<string>("");
  const [chunkDelayMs, setChunkDelayMs] = useState(50);
  const [busy, setBusy] = useState(false);

  const [conversationId, setConversationId] = useState<string | null>(null);
  const [runId, setRunId] = useState<string | null>(null);
  const [connectionState, setConnectionState] =
    useState<ConnectionState>("disconnected");
  const [events, setEvents] = useState<StreamEvent[]>([]);
  const [cursor, setCursor] = useState(0);
  const [log, setLog] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);

  const clientRef = useRef<ResumableStreamClient | null>(null);

  useEffect(() => {
    return () => clientRef.current?.stop();
  }, []);

  function pushLog(line: string) {
    setLog((prev) => [`${new Date().toISOString().slice(11, 23)}  ${line}`, ...prev].slice(0, 40));
  }

  function attachStream(nextRunId: string, initialCursor = 0) {
    clientRef.current?.stop();
    setEvents([]);
    setCursor(initialCursor);
    setError(null);

    const client = new ResumableStreamClient({
      runId: nextRunId,
      initialCursor,
      onConnectionState: (state) => {
        setConnectionState(state);
        pushLog(`connection → ${state}`);
      },
      onEvent: (event) => {
        setEvents((prev) => {
          if (prev.some((e) => e.sequence === event.sequence)) return prev;
          return [...prev, event].sort((a, b) => a.sequence - b.sequence);
        });
        setCursor((c) => Math.max(c, event.sequence));
        if (event.type === "status") {
          pushLog(`status → ${event.status}${event.text ? ` (${event.text})` : ""}`);
        }
      },
      onCursorError: (body) => {
        setError(body.message);
        pushLog(`cursor_error → ${body.message}`);
      },
      onFatal: (message) => {
        setError(message);
        pushLog(message);
      },
    });

    clientRef.current = client;
    client.start();
  }

  async function startRun() {
    setBusy(true);
    setError(null);
    try {
      const body: Record<string, unknown> = {
        content,
        eventCount,
        chunkDelayMs,
      };
      if (failAfter.trim() !== "") {
        body.failAfter = Number(failAfter);
      }

      const path = conversationId
        ? `/api/conversations/${conversationId}/messages`
        : "/api/messages";

      const res = await fetch(path, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        throw new Error(await res.text());
      }
      const data = (await res.json()) as CreateMessageResponse;
      setConversationId(data.conversationId);
      setRunId(data.runId);
      pushLog(`started run ${data.runId}`);
      attachStream(data.runId, 0);
    } catch (err) {
      setError(err instanceof Error ? err.message : "failed to start");
    } finally {
      setBusy(false);
    }
  }

  function dropConnection() {
    clientRef.current?.dropConnection();
    pushLog(`manual drop at cursor=${clientRef.current?.getCursor() ?? cursor}`);
  }

  function resume() {
    if (!runId) return;
    // Keep accumulated events; resume from last cursor.
    const c = clientRef.current?.getCursor() ?? cursor;
    clientRef.current?.stop();

    const client = new ResumableStreamClient({
      runId,
      initialCursor: c,
      onConnectionState: (state) => {
        setConnectionState(state);
        pushLog(`connection → ${state}`);
      },
      onEvent: (event) => {
        setEvents((prev) => {
          if (prev.some((e) => e.sequence === event.sequence)) return prev;
          return [...prev, event].sort((a, b) => a.sequence - b.sequence);
        });
        setCursor((prev) => Math.max(prev, event.sequence));
        if (event.type === "status") {
          pushLog(`status → ${event.status}${event.text ? ` (${event.text})` : ""}`);
        }
      },
      onCursorError: (body) => {
        setError(body.message);
        pushLog(`cursor_error → ${body.message}`);
      },
      onFatal: (message) => {
        setError(message);
        pushLog(message);
      },
    });
    // Seed seen set via existing events by applying cursor only — dedupe in onEvent.
    clientRef.current = client;
    // Pre-mark seen sequences so overlap can't flash duplicates if server re-sends.
    for (const e of events) {
      // access via getCursor only; seen is private — rely on onEvent dedupe + React state
      void e;
    }
    client.start();
    pushLog(`resume from cursor=${c}`);
  }

  const text = assembleText(events);
  const chunkCount = events.filter((e) => e.type === "chunk").length;

  return (
    <div className="app">
      <header>
        <h1>Resumable realtime conversation</h1>
        <p>
          Problem 1 — ordered SSE stream with durable history, cursor resume, and
          honest connection state.
        </p>
      </header>

      <section className="panel">
        <label>
          User message
          <textarea
            value={content}
            onChange={(e) => setContent(e.target.value)}
            disabled={busy}
          />
        </label>

        <div className="controls">
          <label>
            Events
            <input
              type="number"
              min={1}
              max={200}
              value={eventCount}
              onChange={(e) => setEventCount(Number(e.target.value))}
            />
          </label>
          <label>
            Fail after (optional)
            <input
              type="text"
              placeholder="e.g. 8"
              value={failAfter}
              onChange={(e) => setFailAfter(e.target.value)}
            />
          </label>
          <label>
            Chunk delay ms
            <input
              type="number"
              min={0}
              max={2000}
              value={chunkDelayMs}
              onChange={(e) => setChunkDelayMs(Number(e.target.value))}
            />
          </label>
        </div>

        <div className="controls">
          <button onClick={startRun} disabled={busy}>
            Send & stream
          </button>
          <button
            className="secondary"
            onClick={dropConnection}
            disabled={!runId || connectionState === "disconnected"}
          >
            Drop connection
          </button>
          <button
            className="secondary"
            onClick={resume}
            disabled={!runId || connectionState === "connected"}
          >
            Resume from cursor
          </button>
        </div>

        <div className="meta">
          <div>
            Connection{" "}
            <span className="badge" data-state={connectionState}>
              {connectionState}
            </span>
          </div>
          <div>
            Conversation <strong>{conversationId ?? "—"}</strong>
          </div>
          <div>
            Run <strong>{runId ?? "—"}</strong>
          </div>
          <div>
            Cursor <strong>{cursor}</strong> · chunks <strong>{chunkCount}</strong>
          </div>
          {error ? (
            <div style={{ color: "var(--danger)" }}>Error: {error}</div>
          ) : null}
        </div>

        <div className={`stream ${text ? "" : "empty"}`}>
          {text || "Assistant output appears here…"}
        </div>

        <div className="log">
          {log.length === 0 ? <div>Event log empty</div> : null}
          {log.map((line) => (
            <div key={line}>{line}</div>
          ))}
        </div>
      </section>
    </div>
  );
}
