const test = require("node:test");
const assert = require("node:assert/strict");

const {
  MEMORY_STATES,
  normalizeText,
  calculateRetrievalEvidence,
  retrieveRelevantMemories,
  findPossibleConflicts,
  applyCorrection,
  softDeleteMemory,
} = require("../src/memories/memory-engine");

const createMemory = ({
  id,
  userId = "user-001",
  subject = "user",
  predicate,
  value,
  state = MEMORY_STATES.ACTIVE,
  supersedesId = null,
  supersededById = null,
  deletedAt = null,
  messageId = "msg-001",
  category = "general",
}) => ({
  id,
  memoryId: id,
  userId,

  fact: {
    subject,
    predicate,
    value,
  },

  normalizedContent:
    `${subject} ${predicate.replace(/_/g, " ")} ${value}`.toLowerCase(),

  source: {
    type: "message",
    messageId,
    conversationId: "conversation-001",
    fixtureId: null,
    text: `Source for ${id}`,
  },

  category,
  importance: "normal",

  lifecycle: {
    state,
    supersedesId,
    supersededById,
    deletedAt,
  },
});

test("normalizes memory text deterministically", () => {
  assert.equal(normalizeText("User LIVES_in Pune!"), "user live in pune");

  assert.equal(normalizeText("User LIVING in Pune"), "user live in pune");
});

test("memory contains stable identity and provenance", () => {
  const memory = createMemory({
    id: "mem-001",
    predicate: "favorite_language",
    value: "Dart",
    messageId: "msg-language-001",
  });

  assert.equal(memory.memoryId, "mem-001");
  assert.equal(memory.source.messageId, "msg-language-001");
  assert.equal(memory.source.conversationId, "conversation-001");
  assert.equal(memory.lifecycle.state, MEMORY_STATES.ACTIVE);
});

test("retrieval returns relevant active memory with evidence", () => {
  const memories = [
    createMemory({
      id: "mem-001",
      predicate: "lives_in",
      value: "Mumbai",
      category: "location",
    }),

    createMemory({
      id: "mem-002",
      predicate: "favorite_language",
      value: "Dart",
      category: "technology",
    }),
  ];

  const results = retrieveRelevantMemories(memories, "where do I live", 5);

  assert.equal(results.length, 1);
  assert.equal(results[0].memory.memoryId, "mem-001");
  assert.ok(results[0].evidence.score > 0);

  assert.ok(results[0].evidence.matchedTerms.includes("live"));

  assert.equal(results[0].evidence.rule, "deterministic-token-field-match-v1");
});

test("retrieval is bounded by requested limit", () => {
  const memories = [
    createMemory({
      id: "mem-001",
      predicate: "likes",
      value: "coffee",
    }),

    createMemory({
      id: "mem-002",
      predicate: "likes",
      value: "tea",
    }),

    createMemory({
      id: "mem-003",
      predicate: "likes",
      value: "juice",
    }),
  ];

  const results = retrieveRelevantMemories(memories, "what does user like", 2);

  assert.equal(results.length, 2);
});

test("superseded memories are excluded from retrieval", () => {
  const memories = [
    createMemory({
      id: "mem-pune",
      predicate: "lives_in",
      value: "Pune",
      state: MEMORY_STATES.SUPERSEDED,
      supersededById: "mem-mumbai",
    }),

    createMemory({
      id: "mem-mumbai",
      predicate: "lives_in",
      value: "Mumbai",
      supersedesId: "mem-pune",
    }),
  ];

  const results = retrieveRelevantMemories(memories, "where do I live", 5);

  assert.equal(results.length, 1);
  assert.equal(results[0].memory.memoryId, "mem-mumbai");
});

test("explicit correction supersedes the previous memory", () => {
  const oldMemory = createMemory({
    id: "mem-pune",
    predicate: "lives_in",
    value: "Pune",
  });

  const newMemory = createMemory({
    id: "mem-mumbai",
    predicate: "lives_in",
    value: "Mumbai",
    supersedesId: "mem-pune",
  });

  const corrected = applyCorrection([oldMemory], "mem-pune", newMemory);

  assert.equal(corrected[0].lifecycle.state, MEMORY_STATES.SUPERSEDED);

  assert.equal(corrected[0].lifecycle.supersededById, "mem-mumbai");
});

test("uncertain contradiction preserves both active memories", () => {
  const delhi = createMemory({
    id: "mem-delhi",
    predicate: "lives_in",
    value: "Delhi",
    category: "location",
  });

  const conflicts = findPossibleConflicts([delhi], {
    userId: "user-001",
    subject: "user",
    predicate: "lives_in",
    value: "Bangalore",
  });

  assert.equal(conflicts.length, 1);
  assert.equal(conflicts[0].memoryId, "mem-delhi");

  assert.equal(delhi.lifecycle.state, MEMORY_STATES.ACTIVE);
});

test("same fact value is not treated as a contradiction", () => {
  const delhi = createMemory({
    id: "mem-delhi",
    predicate: "lives_in",
    value: "Delhi",
  });

  const conflicts = findPossibleConflicts([delhi], {
    userId: "user-001",
    subject: "user",
    predicate: "lives_in",
    value: "Delhi",
  });

  assert.equal(conflicts.length, 0);
});

test("soft deletion changes lifecycle without removing memory", () => {
  const memory = createMemory({
    id: "mem-delete",
    predicate: "favorite_food",
    value: "Pizza",
  });

  const memories = softDeleteMemory(
    [memory],
    "mem-delete",
    "2026-09-20T00:00:00.000Z",
  );

  assert.equal(memories.length, 1);

  assert.equal(memories[0].lifecycle.state, MEMORY_STATES.DELETED);

  assert.equal(memories[0].lifecycle.deletedAt, "2026-09-20T00:00:00.000Z");
});

test("deleted memories are excluded from retrieval", () => {
  const memory = createMemory({
    id: "mem-delete",
    predicate: "lives_in",
    value: "Pune",
    state: MEMORY_STATES.DELETED,
    deletedAt: "2026-09-20T00:00:00.000Z",
  });

  const results = retrieveRelevantMemories([memory], "where do I live", 5);

  assert.equal(results.length, 0);
});

test("retrieval ordering is deterministic", () => {
  const memories = [
    createMemory({
      id: "mem-b",
      predicate: "likes",
      value: "coffee",
    }),

    createMemory({
      id: "mem-a",
      predicate: "likes",
      value: "tea",
    }),
  ];

  const firstRun = retrieveRelevantMemories(memories, "what does user like", 5);

  const secondRun = retrieveRelevantMemories(
    memories,
    "what does user like",
    5,
  );

  assert.deepEqual(firstRun, secondRun);

  assert.equal(firstRun[0].memory.memoryId, "mem-a");

  assert.equal(firstRun[1].memory.memoryId, "mem-b");
});

test("retrieval evidence explains why memory was selected", () => {
  const memory = createMemory({
    id: "mem-dart",
    predicate: "favorite_language",
    value: "Dart",
    category: "technology",
  });

  const evidence = calculateRetrievalEvidence(memory, "favorite language Dart");

  assert.ok(evidence.score > 0);
  assert.ok(evidence.matchedFields.length > 0);
  assert.ok(evidence.matchedTerms.includes("dart"));

  assert.equal(evidence.rule, "deterministic-token-field-match-v1");
});
