const express = require("express");

const {
  createMemory,
  getMemories,
  getMemoryById,
  retrieveMemories,
  correctMemory,
  deleteMemory,
} = require("./controller");

const router = express.Router();

// Create memory
router.post("/", createMemory);

// Get memories
router.get("/", getMemories);

// Deterministic memory retrieval
router.get("/retrieve", retrieveMemories);

// Inspect one memory
router.get("/:id", getMemoryById);

// Explicitly correct/supersede a memory
router.post("/:id/correct", correctMemory);

// Soft delete memory
router.delete("/:id", deleteMemory);

module.exports = router;
