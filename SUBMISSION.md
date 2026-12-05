# Product Engineering Challenge Submission

## Candidate

- **Name:** Sanjana Bonagiri
- **Email:** bonagirisanjana1116@gmail.com
- **GitHub:** https://github.com/Sanjanabonagiri16
- **Selected problem:** Problem 1 — Resumable Realtime Conversation
- **Demo video:** Not included. Reviewers can reproduce success + reconnect + failure via `npm run dev` / `npm test` / `npm run benchmark` (steps below). PR: https://github.com/caygnus/product-engineer-ps/pull/11

## Run the project

Prerequisites: Node.js 20+ and npm.

```bash
npm install
npm run dev
```

- API: `http://127.0.0.1:8787`
- UI: `http://127.0.0.1:5173` (Vite proxies `/api` to the server)

Optional environment variables (never commit secrets):

| Variable | Default | Meaning |
| --- | --- | --- |
| `PORT` | `8787` | API port |
| `DB_PATH` | `./data/events.sqlite` | SQLite file for durable event history |

### Successful scenario

1. Open the UI.
2. Leave **Events** at 40 (or any value ≥ 1).
3. Click **Send & stream**.
4. Watch connection badge move to `connected`, then `completed`, with ordered assistant text.

### Failure / recovery scenario (reconnect)

1. Start a run with **Events = 40** and **Chunk delay ms = 80**.
2. While streaming, click **Drop connection** (badge → `disconnected`).
3. Click **Resume from cursor**.
4. The client resumes from the last sequence, fills any gap, and finishes without duplicate chunks.

### Generation failure scenario

1. Set **Fail after** to `8`, **Events** to `20`.
2. Send & stream.
3. Run reaches `failed`; partial chunks remain inspectable via the UI and `GET /api/runs/:runId`.

### Service restart recovery

1. Start the API with a file DB: `DB_PATH=./data/demo.sqlite npm start`
2. Start a long run from the UI, then stop the API process mid-stream (`Ctrl+C`).
3. Restart the API with the same `DB_PATH`.
4. `GET /api/runs/:runId` shows `interrupted` with prior chunks preserved; a reconnecting client receives history plus a terminal `interrupted` status event. Generation does **not** silently resume.

## Run the tests

```bash
npm test
```

## Acceptance scenarios and verification

Completed:

- **AC1** Ordered live stream
- **AC2** Missed-event recovery from cursor
- **AC3** Replay/live overlap without duplicate logical events
- **AC4** Service restart → durable history + explicit `interrupted` (generator does not resume)
- **AC5** Generation failure → `failed`, history inspectable, never later `completed`
- **AC6** Unknown/stale cursor → explicit `cursor_unavailable` SSE event

Verification benchmark:

```bash
npm run benchmark
```

Observed result (representative run):

```json
{
  "ok": true,
  "eventCountTarget": 40,
  "observedChunkEvents": 40,
  "observedTotalEvents": 41,
  "missing": 0,
  "duplicates": 0,
  "finalRunStatus": "completed",
  "terminalEventStatus": "completed",
  "interruptCursor": 12,
  "reconstructedMatchesExpected": true
}
```

Failure/recovery demonstrated in video: drop connection mid-run → resume from cursor with zero gaps/duplicates; optional generation-failure path via **Fail after**.

## Architecture and data flow

```
Browser (React)
  └─ ResumableStreamClient (EventSource + cursor + seq dedupe)
        │  POST /api/messages
        │  GET  /api/runs/:id/stream?cursor=N
        ▼
HTTP API (Hono)
  └─ RunOrchestrator
        ├─ Deterministic generator (fake model)
        ├─ Live EventEmitter fan-out
        └─ EventStore (SQLite)
              conversations → user_messages → runs → events(seq)
```

- **EventStore** owns durable identity, monotonic `sequence` per run, and terminal run status.
- **RunOrchestrator** owns in-process generation and live delivery; on boot it marks abandoned `running` rows `interrupted` and appends a status event.
- **SSE stream** replays `sequence > cursor`, then attaches to live fan-out with per-connection sequence dedupe for overlap.
- **Client** keeps a cursor checkpoint and a `Set` of applied sequences so UI never double-renders.

## Technology choices

| Choice | Why | Alternatives considered |
| --- | --- | --- |
| TypeScript + Hono | Small, typed HTTP surface; easy SSE via `streamSSE` | Express, Fastify — more boilerplate for the same job |
| SQLite (`better-sqlite3`) | Zero-ops durable log reviewers can run in minutes | Postgres — better for multi-process, heavier for this exercise |
| SSE | Natural cursor/Last-Event-Id style resume; enough for one-way token streams | WebSockets — better bi-directional chat, more reconnect machinery |
| Vite + React | Matches the role stack; thin UI focused on connection state | Plain HTML — less clear state machine for demos |
| Deterministic fake generator | Tests/benchmark without paid model APIs | Real LLM — optional, out of scope |

Trade-off accepted: single-process live fan-out. Multi-instance delivery would need a shared pub/sub in front of the same durable log.

## Important decisions

1. **Cursor = last applied integer sequence (per run).** Simple, totally ordered, easy to test. Event `id` is stable UUID for identity; ordering is never by wall clock.
2. **Deduplication at two layers.** Server stream suppresses overlap for one connection; client also keys on `sequence` so React state stays correct across drop/resume.
3. **Restart policy: interrupt, do not resume generation.** Persisted chunks remain; run becomes `interrupted`. Silently inventing a new run or pretending completion would be dishonest.
4. **Terminal status is an event, not only a row update.** Clients observing only the stream still learn completion/failure/interruption.

## Assumptions and limitations

- One assistant run per user message; no concurrent runs in a conversation.
- Single API process owns live generation; durability survives restart, live mid-flight tokens do not.
- History retention is unbounded in this prototype (production would expire/truncate and use AC6-style cursor errors).
- No auth, multi-tenancy, or real model provider.
- Reconnect backoff is bounded (8 attempts, exponential cap 4s) in the browser client.

## Production and scale

**Now:** SQLite file + in-process EventEmitter + one generator loop per run.

**First changes for production:**

1. Move the event log to Postgres with `(run_id, sequence)` uniqueness and LISTEN/NOTIFY or a queue for multi-instance live fan-out.
2. Bound retained history (e.g. last N events) and keep the explicit stale-cursor path.
3. Separate “append event” from “deliver to connection” behind a consumer group so generator crashes cannot corrupt ordering.
4. Add cancellation (optional stretch) as a first-class terminal transition.

## AI usage

Used an AI coding assistant only lightly — mostly for small TypeScript/React boilerplate and looking up API signatures. The architecture, event/cursor model, failure and restart behaviour, tests, and benchmark were designed and checked by me. I re-read the important paths, ran `npm test` and `npm run benchmark`, and can walk through any part of the submission in the technical conversation.

## Credibility note

I built and shipped an **Asynchronous Document Processing API** ([Sanjanabonagiri16/Async-Document-processing-API](https://github.com/Sanjanabonagiri16/Async-Document-processing-API)): clients submit a file or URL, work is processed in the background, and callers poll job status (or receive an optional webhook) instead of blocking on a long HTTP request.

**My contribution:** end-to-end design and implementation — FastAPI HTTP surface, PostgreSQL job model with explicit `queued → processing → completed|failed` transitions, Celery + Redis workers, retries with bounded backoff, rate limiting, Docker Compose packaging, and the README/OpenAPI that reviewers use to run it.

**Operational complexity:** concurrent workers (`--concurrency=4`), durable job state across API/worker processes, retry exhaustion vs transient failures, and best-effort webhooks that must not corrupt the job’s source-of-truth status.

**Hard decision:** keep webhooks best-effort and treat `GET /v1/jobs/{id}` as authoritative. Coupling job success to webhook delivery would mark completed work as failed when a customer endpoint timed out — the wrong failure domain for a document pipeline.
