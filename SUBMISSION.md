# Submission
## Demo Video

[Watch the 3–5 minute demo video](https://drive.google.com/file/d/16wN8OH6JMwrzs4VQh7Np4tq-x6jh68fU/view?usp=drivesdk)

## Candidate

- Name: Sayan Sardar
- Selected Problem: Problem 1 — Resumable Realtime Conversation

---

# 1. Solution Overview

I implemented Problem 1 as a resumable realtime conversation system using:

- Node.js
- Express
- SQLite with better-sqlite3
- Server-Sent Events (SSE)
- React + Vite frontend
- Vitest + Supertest for automated tests

The system generates a deterministic assistant response as a sequence of ordered events.

Every event has a durable sequence number associated with a run.

Clients keep a cursor representing the last successfully received sequence number.

When a connection is interrupted, the client reconnects using the last cursor and the server replays all persisted events after that cursor.

---

# 2. Architecture

The system consists of three main parts:

## Backend

The Express backend provides:

- Conversation creation
- User message creation
- Run creation
- Deterministic response generation
- Durable event persistence
- SSE streaming
- Cursor-based replay
- Run state management
- Restart recovery

## Database

SQLite stores:

- conversations
- messages
- runs
- events

The `events` table uses:

- `run_id`
- `sequence`
- `type`
- `data`

A unique constraint on `(run_id, sequence)` prevents duplicate sequence numbers for the same run.

## Frontend

The React frontend:

1. Sends a user message.
2. Receives the generated run ID.
3. Opens an SSE connection.
4. Displays streamed events.
5. Tracks the latest received cursor.
6. Reconnects using that cursor after a connection error.
7. Ignores duplicate sequence numbers.

---

# 3. Event Model

Each run has an ordered event stream.

Example:

```text
sequence 1  -> message
sequence 2  -> message
sequence 3  -> message
...
sequence 40 -> message
sequence 41 -> completed