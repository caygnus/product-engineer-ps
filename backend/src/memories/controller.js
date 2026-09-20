const { db } = require("../service");

const {
  MEMORY_STATES,
  normalizeText,
  retrieveRelevantMemories,
  findPossibleConflicts,
} = require("./memory-engine");

const COLLECTION_NAME = "memories";

const correctMemory = async (req, res) => {
  try {
    const { id } = req.params;
    const { value, source } = req.body;

    if (!value || !source) {
      return res.status(400).json({
        success: false,
        message: "New value and source are required",
      });
    }

    if (!source.messageId && !source.fixtureId) {
      return res.status(400).json({
        success: false,
        message: "Source must contain either messageId or fixtureId",
      });
    }

    const oldMemoryRef = db.collection(COLLECTION_NAME).doc(id);
    const oldMemoryDoc = await oldMemoryRef.get();

    if (!oldMemoryDoc.exists) {
      return res.status(404).json({
        success: false,
        message: "Memory not found",
      });
    }

    const oldMemory = oldMemoryDoc.data();

    if (oldMemory.lifecycle?.state !== MEMORY_STATES.ACTIVE) {
      return res.status(400).json({
        success: false,
        message: "Only an active memory can be corrected",
      });
    }

    const newMemoryRef = db.collection(COLLECTION_NAME).doc();
    const now = new Date();

    const normalizedSubject = String(oldMemory.fact.subject)
      .trim()
      .toLowerCase();

    const normalizedPredicate = String(oldMemory.fact.predicate)
      .trim()
      .toLowerCase();

    const normalizedValue = String(value).trim();

    const newNormalizedContent = normalizeText(
      `${normalizedSubject} ${normalizedPredicate} ${normalizedValue}`,
    );

    const newMemory = {
      memoryId: newMemoryRef.id,

      userId: oldMemory.userId,

      fact: {
        subject: normalizedSubject,
        predicate: normalizedPredicate,
        value: normalizedValue,
      },

      normalizedContent: newNormalizedContent,

      source: {
        type: source.type || "message",
        messageId: source.messageId || null,
        conversationId: source.conversationId || null,
        fixtureId: source.fixtureId || null,
        text: source.text || "",
      },

      category: oldMemory.category || "general",
      importance: oldMemory.importance || "normal",

      lifecycle: {
        state: MEMORY_STATES.ACTIVE,
        supersedesId: id,
        supersededById: null,
        deletedAt: null,
      },

      conflict: {
        status: "none",
        policy: "explicit_correction",
        conflictingMemoryIds: [],
      },

      createdAt: now,
      updatedAt: now,
    };

    const batch = db.batch();

    batch.update(oldMemoryRef, {
      "lifecycle.state": MEMORY_STATES.SUPERSEDED,
      "lifecycle.supersededById": newMemoryRef.id,
      updatedAt: now,
    });

    batch.set(newMemoryRef, newMemory);

    await batch.commit();

    return res.status(201).json({
      success: true,
      message: "Memory corrected successfully",

      data: {
        previousMemory: {
          id,
          state: MEMORY_STATES.SUPERSEDED,
          supersededById: newMemoryRef.id,
        },

        currentMemory: {
          id: newMemoryRef.id,
          ...newMemory,
        },
      },
    });
  } catch (error) {
    console.error("Correct memory error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to correct memory",
    });
  }
};

const createMemory = async (req, res) => {
  try {
    const { userId, subject, predicate, value, source, category, importance } =
      req.body;

    if (!userId || !subject || !predicate || !value || !source) {
      return res.status(400).json({
        success: false,
        message: "User ID, subject, predicate, value, and source are required",
      });
    }

    if (!source.messageId && !source.fixtureId) {
      return res.status(400).json({
        success: false,
        message: "Source must contain either messageId or fixtureId",
      });
    }

    const normalizedSubject = String(subject).trim().toLowerCase();

    const normalizedPredicate = String(predicate).trim().toLowerCase();

    const normalizedValue = String(value).trim();

    const existingSnapshot = await db
      .collection(COLLECTION_NAME)
      .where("userId", "==", userId)
      .get();

    const existingMemories = existingSnapshot.docs.map((doc) => ({
      id: doc.id,
      ...doc.data(),
    }));

    // A normal create never automatically supersedes an existing memory.
    // Possible contradictions are preserved until an explicit correction.
    const conflictingMemories = findPossibleConflicts(existingMemories, {
      userId,
      subject: normalizedSubject,
      predicate: normalizedPredicate,
      value: normalizedValue,
    });

    const memoryRef = db.collection(COLLECTION_NAME).doc();
    const now = new Date();

    const normalizedContent = normalizeText(
      `${normalizedSubject} ${normalizedPredicate} ${normalizedValue}`,
    );

    const memory = {
      memoryId: memoryRef.id,

      userId,

      fact: {
        subject: normalizedSubject,
        predicate: normalizedPredicate,
        value: normalizedValue,
      },

      normalizedContent,

      source: {
        type: source.type || "message",
        messageId: source.messageId || null,
        conversationId: source.conversationId || null,
        fixtureId: source.fixtureId || null,
        text: source.text || "",
      },

      category: category || "general",
      importance: importance || "normal",

      lifecycle: {
        state: MEMORY_STATES.ACTIVE,
        supersedesId: null,
        supersededById: null,
        deletedAt: null,
      },

      conflict: {
        status: conflictingMemories.length > 0 ? "possible_conflict" : "none",

        policy:
          conflictingMemories.length > 0
            ? "preserve_both_until_explicit_correction"
            : "no_conflict",

        conflictingMemoryIds: conflictingMemories.map(
          (item) => item.memoryId || item.id,
        ),
      },

      createdAt: now,
      updatedAt: now,
    };

    await memoryRef.set(memory);

    return res.status(201).json({
      success: true,

      message:
        conflictingMemories.length > 0
          ? "Memory created with a possible conflict; no memory was automatically superseded"
          : "Memory created successfully",

      data: {
        id: memoryRef.id,
        ...memory,
      },

      conflictEvidence: {
        detected: conflictingMemories.length > 0,

        reason:
          conflictingMemories.length > 0
            ? "Same user, subject, and predicate have a different active value"
            : null,

        conflictingMemories: conflictingMemories.map((item) => ({
          memoryId: item.memoryId || item.id,
          value: item.fact?.value || null,
          state: item.lifecycle?.state || null,
        })),

        action: conflictingMemories.length > 0 ? "preserved_both" : "none",
      },
    });
  } catch (error) {
    console.error("Create memory error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to create memory",
    });
  }
};

const getMemories = async (req, res) => {
  try {
    const { userId, includeInactive } = req.query;

    let query = db.collection(COLLECTION_NAME);

    if (userId) {
      query = query.where("userId", "==", userId);
    }

    const snapshot = await query.get();

    let memories = snapshot.docs.map((doc) => ({
      id: doc.id,
      ...doc.data(),
    }));

    if (includeInactive !== "true") {
      memories = memories.filter(
        (memory) => memory.lifecycle?.state === MEMORY_STATES.ACTIVE,
      );
    }

    return res.status(200).json({
      success: true,
      count: memories.length,
      data: memories,
    });
  } catch (error) {
    console.error("Get memories error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to get memories",
    });
  }
};

const getMemoryById = async (req, res) => {
  try {
    const { id } = req.params;

    const memoryDoc = await db.collection(COLLECTION_NAME).doc(id).get();

    if (!memoryDoc.exists) {
      return res.status(404).json({
        success: false,
        message: "Memory not found",
      });
    }

    const memory = memoryDoc.data();

    return res.status(200).json({
      success: true,

      data: {
        id: memoryDoc.id,
        ...memory,

        inspection: {
          source: memory.source || null,
          lifecycle: memory.lifecycle || null,
          conflict: memory.conflict || null,
        },
      },
    });
  } catch (error) {
    console.error("Get memory error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to get memory",
    });
  }
};

const retrieveMemories = async (req, res) => {
  try {
    const { userId, query, limit } = req.query;

    if (!userId || !query) {
      return res.status(400).json({
        success: false,
        message: "User ID and query are required",
      });
    }

    const requestedLimit = Number.parseInt(limit, 10);

    const resultLimit =
      Number.isInteger(requestedLimit) && requestedLimit > 0
        ? Math.min(requestedLimit, 10)
        : 5;

    const snapshot = await db
      .collection(COLLECTION_NAME)
      .where("userId", "==", userId)
      .get();

    const memories = snapshot.docs.map((doc) => ({
      id: doc.id,
      ...doc.data(),
    }));

    // Uses the same deterministic engine as tests and benchmark.
    const results = retrieveRelevantMemories(memories, query, resultLimit);

    return res.status(200).json({
      success: true,

      query: {
        userId,
        text: query,
        limit: resultLimit,
      },

      retrieval: {
        rule: "deterministic-token-field-match-v1",
        activeOnly: true,
        returnedCount: results.length,
      },

      data: results,
    });
  } catch (error) {
    console.error("Retrieve memories error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve memories",
    });
  }
};

const deleteMemory = async (req, res) => {
  try {
    const { id } = req.params;

    const memoryRef = db.collection(COLLECTION_NAME).doc(id);
    const memoryDoc = await memoryRef.get();

    if (!memoryDoc.exists) {
      return res.status(404).json({
        success: false,
        message: "Memory not found",
      });
    }

    const memory = memoryDoc.data();

    if (memory.lifecycle?.state === MEMORY_STATES.DELETED) {
      return res.status(400).json({
        success: false,
        message: "Memory is already deleted",
      });
    }

    const now = new Date();

    await memoryRef.update({
      "lifecycle.state": MEMORY_STATES.DELETED,
      "lifecycle.deletedAt": now,
      updatedAt: now,
    });

    return res.status(200).json({
      success: true,
      message: "Memory deleted successfully",

      data: {
        id,
        state: MEMORY_STATES.DELETED,
        deletedAt: now,
      },
    });
  } catch (error) {
    console.error("Delete memory error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to delete memory",
    });
  }
};

module.exports = {
  createMemory,
  getMemories,
  getMemoryById,
  retrieveMemories,
  correctMemory,
  deleteMemory,
};
