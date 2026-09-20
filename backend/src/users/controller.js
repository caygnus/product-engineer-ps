const { db } = require("../service");

const COLLECTION_NAME = "users";

const createUser = async (req, res) => {
  try {
    const { name, email } = req.body;

    if (!name || !email) {
      return res.status(400).json({
        success: false,
        message: "Name and email are required",
      });
    }

    const userRef = await db.collection(COLLECTION_NAME).add({
      name,
      email,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    return res.status(201).json({
      success: true,
      message: "User created successfully",
      data: {
        id: userRef.id,
        name,
        email,
      },
    });
  } catch (error) {
    console.error("Create user error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to create user",
    });
  }
};

const getUsers = async (req, res) => {
  try {
    const snapshot = await db.collection(COLLECTION_NAME).get();

    const users = snapshot.docs.map((doc) => ({
      id: doc.id,
      ...doc.data(),
    }));

    return res.status(200).json({
      success: true,
      data: users,
    });
  } catch (error) {
    console.error("Get users error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to get users",
    });
  }
};

module.exports = {
  createUser,
  getUsers,
};
