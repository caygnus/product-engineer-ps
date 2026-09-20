const MEMORY_STATES = {
  ACTIVE: "active",
  SUPERSEDED: "superseded",
  DELETED: "deleted",
};

const normalizeText = (text = "") => {
  return String(text)
    .toLowerCase()
    .replace(/_/g, " ")
    .replace(/\blives\b/g, "live")
    .replace(/\bliving\b/g, "live")
    .replace(/\blived\b/g, "live")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
};

const tokenize = (text = "") => {
  const normalized = normalizeText(text);

  if (!normalized) {
    return [];
  }

  return [
    ...new Set(normalized.split(" ").filter((token) => token.length > 1)),
  ];
};

const calculateRetrievalEvidence = (memory, queryText) => {
  const queryTokens = tokenize(queryText);

  const fields = {
    subject: normalizeText(memory.fact?.subject || ""),
    predicate: normalizeText(memory.fact?.predicate || ""),
    value: normalizeText(memory.fact?.value || ""),
    normalizedContent: normalizeText(memory.normalizedContent || ""),
    category: normalizeText(memory.category || ""),
  };

  const weights = {
    subject: 2,
    predicate: 4,
    value: 3,
    normalizedContent: 1,
    category: 2,
  };

  const matchedFields = [];
  const matchedTerms = new Set();

  let score = 0;

  for (const [fieldName, fieldValue] of Object.entries(fields)) {
    if (!fieldValue) {
      continue;
    }

    const fieldTokens = new Set(tokenize(fieldValue));

    const matches = queryTokens.filter((token) => fieldTokens.has(token));

    if (matches.length > 0) {
      matchedFields.push(fieldName);

      matches.forEach((term) => matchedTerms.add(term));

      score += matches.length * weights[fieldName];
    }
  }

  return {
    score,
    matchedFields,
    matchedTerms: [...matchedTerms].sort(),
    rule: "deterministic-token-field-match-v1",
  };
};

const retrieveRelevantMemories = (memories, queryText, limit = 5) => {
  const parsedLimit = Number.parseInt(limit, 10);

  const resultLimit =
    Number.isInteger(parsedLimit) && parsedLimit > 0
      ? Math.min(parsedLimit, 10)
      : 5;

  return memories
    .filter((memory) => memory.lifecycle?.state === MEMORY_STATES.ACTIVE)
    .map((memory) => ({
      memory,
      evidence: calculateRetrievalEvidence(memory, queryText),
    }))
    .filter((result) => result.evidence.score > 0)
    .sort((a, b) => {
      if (b.evidence.score !== a.evidence.score) {
        return b.evidence.score - a.evidence.score;
      }

      const firstId = a.memory.memoryId || a.memory.id || "";

      const secondId = b.memory.memoryId || b.memory.id || "";

      return firstId.localeCompare(secondId);
    })
    .slice(0, resultLimit);
};

const findPossibleConflicts = (
  memories,
  { userId, subject, predicate, value },
) => {
  const normalizedSubject = String(subject).trim().toLowerCase();

  const normalizedPredicate = String(predicate).trim().toLowerCase();

  const normalizedValue = String(value).trim().toLowerCase();

  return memories
    .filter((memory) => {
      if (memory.lifecycle?.state !== MEMORY_STATES.ACTIVE) {
        return false;
      }

      if (memory.userId !== userId) {
        return false;
      }

      const existingSubject = String(memory.fact?.subject || "")
        .trim()
        .toLowerCase();

      const existingPredicate = String(memory.fact?.predicate || "")
        .trim()
        .toLowerCase();

      const existingValue = String(memory.fact?.value || "")
        .trim()
        .toLowerCase();

      return (
        existingSubject === normalizedSubject &&
        existingPredicate === normalizedPredicate &&
        existingValue !== normalizedValue
      );
    })
    .sort((a, b) => {
      const firstId = a.memoryId || a.id || "";

      const secondId = b.memoryId || b.id || "";

      return firstId.localeCompare(secondId);
    });
};

const applyCorrection = (memories, oldMemoryId, newMemory) => {
  return memories.map((memory) => {
    const currentId = memory.memoryId || memory.id;

    if (currentId !== oldMemoryId) {
      return memory;
    }

    return {
      ...memory,

      lifecycle: {
        ...memory.lifecycle,
        state: MEMORY_STATES.SUPERSEDED,
        supersededById: newMemory.memoryId || newMemory.id,
      },
    };
  });
};

const softDeleteMemory = (
  memories,
  memoryId,
  deletedAt = "deterministic-test-time",
) => {
  return memories.map((memory) => {
    const currentId = memory.memoryId || memory.id;

    if (currentId !== memoryId) {
      return memory;
    }

    return {
      ...memory,

      lifecycle: {
        ...memory.lifecycle,
        state: MEMORY_STATES.DELETED,
        deletedAt,
      },
    };
  });
};

module.exports = {
  MEMORY_STATES,
  normalizeText,
  tokenize,
  calculateRetrievalEvidence,
  retrieveRelevantMemories,
  findPossibleConflicts,
  applyCorrection,
  softDeleteMemory,
};
