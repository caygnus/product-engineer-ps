const { db } = require("../service");

const COLLECTION_NAME = "conversations";

const createConversation = async (req, res) => {
  try {
    const { userId, title } = req.body;

    if (!userId) {
      return res.status(400).json({
        success: false,
        message: "User ID is required",
      });
    }

    const conversation = {
      userId,
      title: title || "New Conversation",
      messages: [],
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    const conversationRef = await db
      .collection(COLLECTION_NAME)
      .add(conversation);

    return res.status(201).json({
      success: true,
      message: "Conversation created successfully",
      data: {
        id: conversationRef.id,
        ...conversation,
      },
    });
  } catch (error) {
    console.error("Create conversation error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to create conversation",
    });
  }
};

const getConversations = async (req, res) => {
  try {
    const { userId } = req.query;

    let query = db.collection(COLLECTION_NAME);

    if (userId) {
      query = query.where("userId", "==", userId);
    }

    const snapshot = await query.get();

    const conversations = snapshot.docs.map((doc) => ({
      id: doc.id,
      ...doc.data(),
    }));

    return res.status(200).json({
      success: true,
      data: conversations,
    });
  } catch (error) {
    console.error("Get conversations error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to get conversations",
    });
  }
};

const getConversationById = async (req, res) => {
  try {
    const { id } = req.params;

    const conversationDoc = await db.collection(COLLECTION_NAME).doc(id).get();

    if (!conversationDoc.exists) {
      return res.status(404).json({
        success: false,
        message: "Conversation not found",
      });
    }

    return res.status(200).json({
      success: true,
      data: {
        id: conversationDoc.id,
        ...conversationDoc.data(),
      },
    });
  } catch (error) {
    console.error("Get conversation error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to get conversation",
    });
  }
};

const addMessage = async (req, res) => {
  try {
    const { id } = req.params;
    const { role, content } = req.body;

    if (!role || !content) {
      return res.status(400).json({
        success: false,
        message: "Role and content are required",
      });
    }

    if (!["user", "assistant"].includes(role)) {
      return res.status(400).json({
        success: false,
        message: "Role must be user or assistant",
      });
    }

    const conversationRef = db.collection(COLLECTION_NAME).doc(id);

    const conversationDoc = await conversationRef.get();

    if (!conversationDoc.exists) {
      return res.status(404).json({
        success: false,
        message: "Conversation not found",
      });
    }

    const conversationData = conversationDoc.data();

    const newMessage = {
      role,
      content,
      createdAt: new Date(),
    };

    const messages = conversationData.messages || [];

    messages.push(newMessage);

    await conversationRef.update({
      messages,
      updatedAt: new Date(),
    });

    return res.status(200).json({
      success: true,
      message: "Message added successfully",
      data: newMessage,
    });
  } catch (error) {
    console.error("Add message error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to add message",
    });
  }
};

const deleteConversation = async (req, res) => {
  try {
    const { id } = req.params;

    const conversationRef = db.collection(COLLECTION_NAME).doc(id);

    const conversationDoc = await conversationRef.get();

    if (!conversationDoc.exists) {
      return res.status(404).json({
        success: false,
        message: "Conversation not found",
      });
    }

    await conversationRef.delete();

    return res.status(200).json({
      success: true,
      message: "Conversation deleted successfully",
    });
  } catch (error) {
    console.error("Delete conversation error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to delete conversation",
    });
  }
};

module.exports = {
  createConversation,
  getConversations,
  getConversationById,
  addMessage,
  deleteConversation,
};
