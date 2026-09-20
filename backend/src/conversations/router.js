const express = require("express");

const {
  createConversation,
  getConversations,
  getConversationById,
  addMessage,
  deleteConversation,
} = require("./controller");

const router = express.Router();

router.post("/", createConversation);
router.get("/", getConversations);
router.get("/:id", getConversationById);
router.post("/:id/messages", addMessage);
router.delete("/:id", deleteConversation);

module.exports = router;
