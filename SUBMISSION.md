# Product Engineering Challenge Submission

## Candidate

- **Name:** [YOUR NAME HERE]
- **Email:** [YOUR EMAIL HERE]
- **GitHub:** [YOUR GITHUB / FORK URL HERE]
- **Selected problem:** Problem 1 — Resumable Realtime Conversation
- **Demo video:** [DEMO VIDEO URL HERE]

## Run the project

**Prerequisites**
- Java 21+
- Maven 3.9+ (or use the included Maven Wrapper)

No API keys or external model credentials are required. The reply generator is a deterministic fake generator.

```text
./mvnw spring-boot:run
```

Equivalent without the wrapper:

```text
mvn spring-boot:run
```

Then open the UI at:

```text
http://localhost:8080
```

H2 file database path (created at runtime, gitignored): `./data/caygnus_db`.

### Successful scenario (ordered live stream + reconnect)

1. Open `http://localhost:8080`.
2. Type a message and click **Send Message**.
3. Watch connection state move to `CONNECTING` → `CONNECTED` and assistant chunks accumulate in order.
4. While streaming, click **Simulate Interruption** (closes the EventSource; run continues server-side).
5. Click **Reconnect** — the client resumes from `Last Received Cursor` via  
   `GET /api/runs/{runId}/events?cursor={lastCursor}` with no duplicate display.
6. Connection state ends at `COMPLETED`.

### Failure / recovery scenario (generator failure)

1. Check **Fail after N events** and set N to `5`.
2. Send a message.
3. Observe partial assistant text, then connection/run state `FAILED`.
4. Durable history remains inspectable via `GET /api/runs/{runId}` (status `FAILED`, event count includes chunks + terminal failure event).
5. A failed run cannot later become `COMPLETED` (enforced in domain logic and covered by tests).

## Run the tests

```text
./mvnw clean test
```

Equivalent:

```text
mvn clean test
```

This runs AC1–AC6 integration tests and the verification benchmark. Tests use an in-memory H2 database and the deterministic fake generator (no paid external services, no long fixed sleeps).

## Acceptance scenarios and verification

All six acceptance scenarios are implemented and covered by `ResumableConversationIntegrationTest`.

| Scenario | Behaviour in this submission | Test |
| --- | --- | --- |
| **AC1** Ordered live stream | Events persist with strict `sequenceNumber` 1..N (+1). SSE delivers them in order; run reaches `COMPLETED`. | `ac1_orderedLiveStream` |
| **AC2** Missed-event recovery | Reconnect with `cursor=5` returns only sequences `> 5`. | `ac2_missedEventRecovery_replayAfterCursor` |
| **AC3** Replay/live overlap | Mid-run disconnect + reconnect; server tracks last delivered seq per SSE session; client also drops `seq <= cursor`. No duplicate logical events. | `ac3_replayLiveOverlap_deduplicates` |
| **AC4** Service restart | H2 **file** DB survives process/context restart. Same run + events remain queryable and replayable by cursor. | `ac4_serviceRestartRecovery` |
| **AC5** Generation failure | `failAfterEventCount=5` → text events 1..5 persisted, run `FAILED`, `markCompleted()` rejected. | `ac5_generationFailure_neverCompletes` |
| **AC6** Unknown/stale cursor | `cursor` &lt; 0 or `cursor` &gt; highest sequence → HTTP **400** JSON `{ "error": "invalid_cursor", "recoverable": true }`. | `ac6_unknownOrStaleCursor_returnsRecoverableBadRequest` |

### Verification benchmark

```text
./mvnw clean test -Dtest=VerificationBenchmarkTest
```

Or as part of the full suite:

```text
./mvnw clean test
```

**Observed result** (from a successful local run of `VerificationBenchmarkTest`):

```text
expectedEvents  = 32
receivedEvents  = 32
uniqueEvents    = 32
missingEvents   = 0
duplicateEvents = 0
finalRunStatus  = COMPLETED
interruptCursor = 12
```

The benchmark starts a run of 32 text chunks, interrupts around sequence 12, reconnects with that cursor, reconstructs the full text-event set, and asserts zero missing and zero duplicate text events with terminal status `COMPLETED`.

### Failure/recovery for the demo video

Show at least one of:
- **Interruption + reconnect** using the UI buttons (AC2/AC3), or
- **Fail after N events** (AC5), or
- Describe/show restart durability (AC4; covered automatically in tests against a file H2 DB).

## Architecture and data flow

```text
Browser (index.html / app.js)
    |  POST /api/conversations
    |  POST /api/conversations/{id}/messages
    |  GET  /api/runs/{runId}/events?cursor=N   (EventSource / SSE)
    v
Controllers (ConversationController, RunSseController)
    v
ConversationService                    SseStreamService
  - create conversation/message/run      - validate cursor (AC6)
  - async FakeResponseGenerator          - replay seq > cursor
  - persist Event (maxSeq+1)             - subscribe while RUNNING
  - AFTER COMMIT → publish               - per-connection lastDelivered
    v                                    - skip duplicate seq (AC3)
H2 file DB (JPA entities)
  Conversation, Message, Run, Event
  UNIQUE (run_id, sequence_number)
```

**Data flow for one reply**
1. Client creates a conversation (once) and posts a user message.
2. Service persists `Message` + `Run(RUNNING)` and starts async generation.
3. For each chunk: allocate `sequenceNumber = max(run) + 1`, persist `Event`, then publish to SSE subscribers **after commit**.
4. SSE clients: replay durable history after cursor, then receive live events; session tracker prevents replay→live duplicates.
5. On success: persist `RUN_COMPLETED`, mark run `COMPLETED`, complete emitters. On generator failure: persist `RUN_FAILED`, mark `FAILED` (never completes later).

## Technology choices

| Choice | Why | Alternatives considered | Trade-off accepted |
| --- | --- | --- | --- |
| **Java 21 + Spring Boot + Maven** | Fast HTTP/SSE + JPA wiring, clear layering for a short exercise | Node/Express, Quarkus | Heavier than a script, but strong typing and test support |
| **H2 file DB** | Durable across process restart (AC4) with zero ops setup | Postgres, SQLite | Not multi-node; fine for the prototype |
| **SSE (SseEmitter + EventSource)** | One-way server→client stream maps cleanly to chat tokens; cursor resume is natural | WebSockets | No client→server on the same socket (REST covers writes) |
| **Vanilla HTML/JS/CSS** | Minimal demo UI; no frontend build step | React/Vue | Less polish; enough for connection-state demos |
| **Deterministic fake generator** | Required for tests/benchmark; no paid model dependency | Real LLM API | Not a model-quality exercise |

## Important decisions

1. **Persist-before-publish (after commit)**  
   Events are written to H2 inside a transaction; SSE fan-out runs only after commit so reconnecting clients never see unpublished history gaps.

2. **Cursor = last applied sequence number**  
   `cursor=0` means “from the start”. Replay returns `sequenceNumber > cursor`. Invalid/stale cursors get an explicit recoverable HTTP 400 rather than silent skips.

3. **Restart policy for in-progress generation**  
   Completed/failed history always survives restart (file H2). An in-progress generator itself is not resumed across JVM death in this prototype; durable events and terminal states remain correct. (Either resume or fail-on-restart is allowed by the brief; we document this as “history durable, live generator not resumed.”)

4. **Deduplication at the SSE session**  
   Each connection tracks the highest delivered sequence and ignores overlaps when live events race with replay.

## Assumptions and limitations

**Assumptions**
- One assistant run at a time per started message (concurrent multi-run is out of scope).
- Client reconnect is manual in the UI (Simulate Interruption / Reconnect); automatic backoff is not implemented beyond documenting the intentional control.
- Sequence numbers are contiguous integers starting at 1 per run.

**Limitations / deliberately unfinished**
- No authentication, multi-tenancy, or multi-server ordering.
- No real model provider.
- No user-initiated cancellation (optional stretch only).
- No production retention/expiry of old events (all events kept for the demo DB).
- UI is functional, not visually polished.
- Automatic reconnect with bounded backoff is not built into the frontend (buttons demonstrate the protocol).

## Production and scale

**What this submission does now**
- Single-process Spring Boot app, H2 file store, in-memory SSE subscriber maps, async generation on a small thread pool.

**What I would change first for production**
1. **Replace H2 with Postgres** (or similar) and add retention (e.g. keep last N events per run) with an explicit stale-cursor recovery path when history was compacted — matching the follow-up discussion prompt.
2. **Move live fan-out off the web node’s heap** (Redis pub/sub or a log/queue) so multiple app instances can serve reconnects.
3. **Add bounded automatic reconnect** on the client (jittered backoff, max attempts) and observability (runId, seq, disconnect reason metrics).
4. **Idempotent write APIs** and clearer backpressure if generators become slower or fan-out grows.

## AI usage

Cursor was used for scaffolding the Spring Boot project structure, generating domain/service/controller code, refactoring, and writing integration tests and the verification benchmark.  

All generated output was reviewed for protocol correctness (ordering, cursor semantics, terminal states) and verified with `./mvnw clean test` (AC1–AC6 + benchmark) plus manual UI checks of streaming, interruption, reconnect, and failure-after-N.

## Credibility note

This submission’s behaviour was verified through automated integration tests (AC1–AC6), the verification benchmark (32 events, interrupt at cursor 12, zero missing/duplicate text events, `COMPLETED`), and manual exercise of the static chat UI (live stream, simulate interruption, reconnect, fail-after-N). Code paths for persistence-before-publish, SSE replay/live overlap deduplication, and failed-run immutability were reviewed against the problem brief before submission.

_[Candidate: optionally replace/extend this section with one previously shipped product — problem solved, your contribution, scale/complexity, one hard decision, and a public link if available.]_
