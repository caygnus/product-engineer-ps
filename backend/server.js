require("dotenv").config();

const express = require("express");
const cors = require("cors");

const { db } = require("./src/service");

const app = express();

const PORT = process.env.PORT || 5000;

app.use(cors());
app.use(express.json());

app.get("/health", (req, res) => {
  res.status(200).json({
    success: true,
    message: "Trustworthy Memory API is running",
  });
});

app.get("/firestore-test", async (req, res) => {
  try {
    await db.collection("system").doc("connection-test").set({
      message: "Firestore connected successfully",
      connected: true,
      createdAt: new Date(),
    });

    res.status(200).json({
      success: true,
      message: "Firestore connection successful",
    });
  } catch (error) {
    console.error("Firestore connection error:", error);

    res.status(500).json({
      success: false,
      message: "Firestore connection failed",
      error: error.message,
    });
  }
});

app.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
});
