# Product Engineering Challenge Submission

## Candidate

- **Name:** Ritesh Sinha
- **Email:** ritesh.sinha.cse2024@gmail.com
- **GitHub:** https://github.com/riteshsinha1234
- **Selected problem:** Problem 4 — Trustworthy Long-Term Memory
- **Demo video:** https://drive.google.com/file/d/1iYMtugJreJ8duLKz8pJKNCifQWQd6MBu/view?usp=sharing

## Run the project

### Prerequisites

- Node.js 22 or a compatible recent Node.js version
- npm
- Flutter SDK for the optional mobile client
- A Firebase project with Firestore enabled
- Firebase Admin service-account credentials for local backend development

The core memory engine, automated tests, and deterministic benchmark do not require a paid model API or external AI service.

### Backend setup

From the repository root:

```text
cd backend
npm install
```

Create `backend/.env` with the required configuration:

```text
PORT=5000
```

For the Firestore-backed API, provide Firebase Admin credentials locally through `serviceAccountKey.json` or an equivalent secure Firebase Admin configuration.

`serviceAccountKey.json`, `.env`, API keys, and other credentials must not be committed to the repository.

Start the backend:

```text
cd backend
npm run dev
```

The API runs locally on:

```text
http://localhost:5000
```

Health check:

```text
GET /health
```

### Optional Flutter client

The repository also contains a small Flutter client used to verify communication with the backend.

Create `mobile/.env`:

```text
API_BASE_URL=http://<BACKEND_HOST>:5000/api
```

For a physical Android device, `<BACKEND_HOST>` should be the development machine's reachable LAN address rather than `localhost`.

Then run:

```text
cd mobile
flutter pub get
flutter run
```

The Flutter client is intentionally minimal because a polished memory-management interface is outside the scope of Problem 4.

### Successful scenario

A reviewer can exercise the Firestore-backed API using the memory endpoints.

Store a memory:

```text
POST /api/memories
```

A memory contains:

- stable `memoryId`
- `userId`
- structured `fact`
- normalized content
- source provenance
- lifecycle state
- conflict metadata
- creation and update timestamps

Retrieve relevant current memories:

```text
GET /api/memories/retrieve?userId=<USER_ID>&query=<QUERY>&limit=5
```

Inspect a memory:

```text
GET /api/memories/<MEMORY_ID>
```

Correct a memory:

```text
POST /api/memories/<MEMORY_ID>/correct
```

Delete a memory:

```text
DELETE /api/memories/<MEMORY_ID>
```

A successful explicit correction creates a new stable memory and changes the previous memory to `superseded`. The historical memory remains inspectable but is excluded from normal current retrieval.

### Failure/recovery scenario

The important conservative recovery case is an uncertain contradiction.

If an active memory exists for a subject and predicate and a normal create operation introduces a different value, the engine does not silently replace the previous fact.

Instead, it:

- preserves both memories
- marks the new memory with `possible_conflict`
- uses the policy `preserve_both_until_explicit_correction`
- exposes the conflicting memory IDs
- waits for an explicit correction before creating a supersession relationship

This prevents an uncertain candidate from destroying valid history.

## Run the tests

From `backend`:

```text
npm test
```

Observed result:

```text
tests 12
pass 12
fail 0
```

The deterministic tests cover:

- text normalization
- stable memory identity and provenance
- relevant active retrieval with evidence
- bounded retrieval
- exclusion of superseded memories
- explicit correction/supersession
- uncertain contradictions
- same-value non-conflicts
- soft deletion
- exclusion of deleted memories
- deterministic ordering
- retrieval evidence

No paid external service is required by the automated test suite.

## Acceptance scenarios and verification

### AC1 — Store with provenance

Completed.

Each stored memory receives a stable identifier and contains source metadata. The source can reference a message or deterministic fixture using fields such as:

```text
source.type
source.messageId
source.conversationId
source.fixtureId
source.text
```

The inspection endpoint exposes both provenance and lifecycle information.

### AC2 — Relevant retrieval

Completed.

Retrieval considers active memories only and returns a bounded number of results.

Each result contains observable evidence including:

```text
score
matchedFields
matchedTerms
rule
```

The current rule is:

```text
deterministic-token-field-match-v1
```

### AC3 — Explicit correction

Completed.

The Pune-to-Mumbai scenario was implemented using explicit correction semantics.

When the active Pune memory is corrected to Mumbai:

- a new memory with a new stable ID is created for Mumbai
- Mumbai has `supersedesId` pointing to Pune
- Pune becomes `superseded`
- Pune has `supersededById` pointing to Mumbai
- normal retrieval considers only the active Mumbai memory
- historical inspection can still explain the correction chain

The update is performed using a Firestore batch so the old lifecycle transition and creation of the replacement memory are committed together.

### AC4 — Uncertain contradiction

Completed.

Normal memory creation does not automatically supersede an active memory merely because the new value differs.

For the same user, subject, and predicate with a different active value, the engine detects a possible conflict and applies:

```text
preserve_both_until_explicit_correction
```

This conservative policy preserves history until replacement intent is explicit.

The deterministic fixture includes two ambiguous conflict cases.

### AC5 — Deletion

Completed.

Deletion uses soft-deletion semantics.

The memory remains stored for lifecycle/history inspection, while its lifecycle changes to:

```text
deleted
```

and `deletedAt` is recorded.

Deleted memories are excluded from current retrieval.

### AC6 — Stable evaluation

Completed.

The benchmark uses version-controlled JSON fixtures and the deterministic memory engine. It does not depend on a live model, embeddings provider, or paid external service.

Repeated runs use deterministic scoring and stable memory-ID tie-breaking.

## Verification benchmark

Run from `backend`:

```text
npm run benchmark
```

The version-controlled fixture currently contains:

```text
36 memories
6 explicit correction/supersession chains
2 ambiguous conflict pairs
27 fixed retrieval queries
```

This exceeds the required minimum of 30 memories, five correction chains, two ambiguous conflicts, and 20 fixed queries.

Observed benchmark result:

```text
Benchmark Summary
Passed: 27/27
Failed: 0/27

All benchmark queries passed.
```

The benchmark reports each query, returned memory IDs, expected inclusions, expected exclusions, and retrieval evidence.

It fails with a non-success process exit state when any query does not satisfy its expected inclusion/exclusion contract.

## Failure or recovery scenario demonstrated

The demo will show an ambiguous contradiction where two different values exist for the same subject and predicate without explicit evidence that the new statement replaces the old one.

The engine preserves both rather than silently deleting or superseding one.

A reviewer can reproduce this by creating one active memory and then performing a normal create with:

- the same `userId`
- the same `subject`
- the same `predicate`
- a different `value`

The returned memory contains `possible_conflict`, the conservative policy, and the IDs of conflicting memories.

An explicit correction can later establish the authoritative supersession relationship.

## Architecture and data flow

The implementation separates persistence/API responsibilities from deterministic memory-domain logic.

```text
Flutter client (optional)
        |
        v
Express API
        |
        v
Memory Controller
   |            |
   |            +----------------+
   v                             v
Firestore                 Memory Engine
                                  |
                    +-------------+-------------+
                    |                           |
                    v                           v
             Automated Tests              Benchmark
```

### Express API

Provides HTTP endpoints for storing, inspecting, retrieving, correcting, and deleting memories.

### Memory controller

`backend/src/memories/controller.js`

Responsible for:

- request validation
- Firestore reads/writes
- source persistence
- explicit correction transactions/batches
- API responses
- lifecycle persistence

The controller delegates deterministic retrieval and conflict logic to the memory engine.

### Memory engine

`backend/src/memories/memory-engine.js`

Contains pure deterministic domain logic for:

- normalization
- tokenization
- retrieval scoring
- retrieval evidence
- bounded ranking
- active-state filtering
- possible-conflict detection
- lifecycle transformations used by deterministic tests

Keeping this logic independent of Firestore allows the same behavior to be exercised without external infrastructure.

### Firestore

Stores durable API memories and their provenance/lifecycle metadata.

The main memory lifecycle is:

```text
active
   |
   | explicit correction
   v
superseded

active
   |
   | user deletion
   v
deleted
```

Supersession history is represented through:

```text
supersedesId
supersededById
```

### Deterministic fixture

`backend/fixtures/memories.json` contains the fixed memory dataset.

`backend/fixtures/queries.json` contains fixed queries and their expected inclusions/exclusions.

### Benchmark runner

`backend/benchmark.js` loads the version-controlled fixtures and executes them using the same deterministic memory engine used by the API's retrieval logic.

## Technology choices

### Node.js and Express

I chose Node.js with Express because the memory capability maps naturally to a small HTTP service and JavaScript makes it straightforward to keep the deterministic domain engine separate from transport and persistence concerns.

The implementation intentionally avoids a large application framework because the exercise focuses on memory semantics rather than infrastructure complexity.

### Firebase Firestore

Firestore provides durable document storage and supports the lifecycle/provenance model without requiring a large relational schema.

It also supports batched writes, which are useful for explicit correction because superseding the previous memory and creating its replacement should be treated as one logical operation.

A relational database such as PostgreSQL would also be appropriate, particularly at larger scale where stronger relational constraints, indexing strategies, and complex historical queries become important.

### Flutter

Flutter is used only as a lightweight client demonstrating communication with the backend.

The challenge explicitly places polished memory-management UI outside scope, so most implementation effort is concentrated in the backend memory semantics, deterministic tests, and benchmark.

### Deterministic lexical retrieval

I deliberately did not introduce embeddings or a live LLM.

For this challenge, deterministic weighted token matching makes retrieval:

- repeatable
- inspectable
- inexpensive
- easy to test
- independent of paid external services

The trade-off is lower semantic recall for paraphrases and synonyms compared with embedding-based retrieval.

## Important decisions

### 1. What qualifies as a memory

A memory is a structured fact associated with a user:

```text
subject + predicate + value
```

For example:

```text
user + lives_in + Mumbai
```

The structured representation makes contradictions and correction relationships easier to reason about than opaque free-form text alone.

`normalizedContent` is also stored to support deterministic retrieval.

Automatic extraction from arbitrary conversation was intentionally left outside the core implementation because extraction is optional in the brief and would introduce model-dependent behavior unrelated to the central lifecycle problem.

### 2. Identity and correction

Each memory receives its own stable identifier.

A correction does not mutate the old fact into a different historical fact. Instead, it creates a new memory and changes the previous memory's lifecycle to `superseded`.

The two records are linked through `supersedesId` and `supersededById`.

This preserves provenance and makes the history understandable.

For the follow-up scenario:

```text
Pune -> Mumbai -> Pune
```

the second Pune statement would create a new Pune memory with a new stable ID.

The chain would be:

```text
Pune #1
state: superseded
supersededById: Mumbai

        ↓

Mumbai
state: superseded
supersedesId: Pune #1
supersededById: Pune #2

        ↓

Pune #2
state: active
supersedesId: Mumbai
```

The original Pune record is not reactivated because doing so would blur the chronology and provenance of two different periods in which Pune was current.

Current retrieval therefore returns only `Pune #2`, while inspection preserves the complete history.

### 3. Explicit correction vs uncertain contradiction

Replacement requires explicit correction intent.

A different value supplied through ordinary memory creation is treated conservatively as a possible contradiction rather than automatically replacing the existing value.

This distinction prevents weak or ambiguous evidence from silently destroying current state.

## Relevance calculation

Retrieval is deterministic lexical matching.

The query and memory fields are normalized and tokenized.

Fields receive different weights:

```text
subject            2
predicate          4
value              3
normalizedContent  1
category            2
```

Matching query terms contribute according to the field in which they matched.

Only results with a score greater than zero are returned.

Results are sorted by:

1. score descending
2. stable memory ID ascending as a deterministic tie-breaker

The result count is bounded, with the API enforcing a maximum of 10 memories and using 5 by default.

## Retrieval evidence

Every selected result exposes:

```text
score
matchedFields
matchedTerms
rule
```

This provides an observable explanation of why a memory was selected without relying on opaque model-generated prose.

## Deletion semantics

Deletion is soft rather than physical.

A deleted memory receives:

```text
lifecycle.state = deleted
lifecycle.deletedAt = <timestamp>
```

It is immediately excluded from current retrieval.

Soft deletion was selected for the prototype because it makes lifecycle behavior inspectable and allows the demo/test suite to prove that deletion occurred correctly.

In a production system, privacy and regulatory requirements may require irreversible hard deletion after an appropriate retention or recovery window.

## Sensitive and high-risk memories

The submitted prototype does not implement automatic sensitive-data classification.

In production, I would treat sensitive memories differently by:

- minimizing collection
- requiring clear product justification for persistence
- avoiding automatic persistence for high-risk categories
- encrypting data in transit and at rest
- enforcing strict user/account isolation
- providing explicit inspection and deletion controls
- applying retention policies
- recording access and lifecycle audit events where appropriate
- supporting irreversible deletion when required
- avoiding sensitive memories in logs, analytics, and retrieval traces

Some categories should require explicit user consent or should not be stored at all.

## Assumptions and limitations

### Assumptions

- Structured memory candidates are accepted directly.
- A correction endpoint represents explicit replacement intent.
- Normal creation with a conflicting value does not imply replacement.
- Retrieval operates on a single user's memories.
- Superseded and deleted memories are historical records rather than current context.
- Deterministic behavior is more important than semantic retrieval sophistication for this exercise.

### Known limitations

- Retrieval is lexical rather than embedding-based.
- Synonyms and broad semantic paraphrases may not match.
- Free-form automatic memory extraction is not implemented.
- Sensitive-memory classification is not implemented.
- The prototype does not include authentication/authorization.
- The API currently reads a user's candidate memories before performing deterministic in-process ranking.
- Firestore is used for the running API, while the deterministic benchmark deliberately uses local version-controlled fixtures.
- Conflict detection is intentionally conservative and does not attempt to infer replacement intent from natural language.
- The Flutter client is intentionally minimal.
- Multi-user sharing is not implemented.
- Image, audio, and document memories are not implemented.

These limitations are deliberate because the challenge prioritizes provenance, lifecycle correctness, explainability, and deterministic behavior over feature breadth.

## Production and scale

The submitted implementation is intentionally designed for a small challenge-sized dataset.

Currently, retrieval loads a user's memories and performs deterministic scoring in application memory. This is simple and transparent but would not be appropriate for very large memory collections.

At greater scale, I would first change the retrieval architecture.

Potential production improvements include:

- indexed filtering by user, lifecycle, category, and memory type
- candidate generation before detailed ranking
- pagination for history/inspection
- database-level lifecycle indexes
- caching frequently used current memories
- stronger concurrency/version checks for simultaneous corrections
- transactional reconciliation where multiple related records change
- background retention/deletion workflows
- observability around retrieval latency and result quality
- access-control enforcement
- encryption/key-management policies
- rate limiting and abuse protection

For semantic retrieval at higher volume, I would consider a hybrid approach:

```text
structured filters
      +
lexical retrieval
      +
embedding/vector candidate retrieval
      +
deterministic lifecycle filtering
```

Lifecycle rules would remain authoritative even if embeddings were introduced. A semantically similar superseded or deleted memory must never become current simply because its vector score is high.

## AI usage

I used ChatGPT while completing this challenge.

It assisted with:

- discussing the memory data model
- reviewing lifecycle and provenance requirements
- implementing and refining deterministic retrieval
- structuring conflict handling
- creating deterministic automated tests
- designing the benchmark fixture and runner
- reviewing architecture and documentation

I remained responsible for integrating and running the submitted code.

AI-assisted output was reviewed through direct code inspection and execution. The important owned behaviors were validated using deterministic automated tests and the version-controlled benchmark.

Observed verification results were:

```text
Automated tests: 12/12 passed
Benchmark: 27/27 passed
```

No benchmark result is based solely on AI-generated prose or a live model response.

## Credibility note

### My Mudra One

My Mudra One is a production finance and banking application that provides users with access to financial services, financial calculation modules, multilingual functionality, and utility payment capabilities. The application includes modules such as tax calculators and mutual-fund-related functionality, as well as BillDesk-powered payments for utilities including electricity, water, gas, and broadband.

My contribution covered both the mobile frontend and backend. I developed Flutter functionality using BLoC architecture, worked across 30+ application screens and financial modules, developed backend services using Go, integrated backend APIs with the Flutter application, integrated BillDesk payment APIs/payment flows, and deployed the backend on AWS.

The application is publicly available as an Android application. I do not have a verified active-user count, so I am intentionally not claiming one. From an engineering perspective, the project involved a multi-screen Flutter application, multilingual support, financial workflows, backend services, cloud deployment, and integration with an external payment provider.

One of the more challenging engineering areas was the BillDesk payment integration. Payment processing required coordinating the Flutter client, application state, backend APIs, and the external payment service. I used BLoC to keep client-side payment state predictable while keeping payment-related server processing and external API interaction in the backend. I also worked on deploying the Go backend to AWS so the mobile application could communicate with a remotely hosted service.

Public evidence:

My Mudra One — Google Play:
https://play.google.com/store/apps/details?id=app.mymudra1.com&hl=en_IN