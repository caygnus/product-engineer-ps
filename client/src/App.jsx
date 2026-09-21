import { useEffect, useRef, useState } from "react";
import "./App.css";

const API_URL = "http://localhost:3000";

function App() {
  const [conversationId] = useState("demo-conversation");

  const [message, setMessage] = useState("");
  const [userMessage, setUserMessage] = useState("");
  const [reply, setReply] = useState("");

  const [status, setStatus] = useState("disconnected");
  const [runId, setRunId] = useState(null);
  const [cursor, setCursor] = useState(0);
  const [error, setError] = useState("");

  const eventSourceRef = useRef(null);
  const cursorRef = useRef(0);
  const statusRef = useRef("disconnected");

  const receivedSequences = useRef(new Set());

  useEffect(() => {
    return () => {
      eventSourceRef.current?.close();
    };
  }, []);

  function updateStatus(newStatus) {
    statusRef.current = newStatus;
    setStatus(newStatus);
  }

  async function sendMessage() {
    if (!message.trim()) return;

    const text = message.trim();

    eventSourceRef.current?.close();

    setUserMessage(text);
    setMessage("");
    setReply("");
    setError("");

    cursorRef.current = 0;
    setCursor(0);

    receivedSequences.current.clear();

    updateStatus("connecting");

    try {
      const response = await fetch(
        `${API_URL}/conversations/${conversationId}/messages`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            content: text,
          }),
        }
      );

      if (!response.ok) {
        throw new Error("Failed to create message");
      }

      const data = await response.json();

      setRunId(data.runId);

      connectToRun(data.runId, 0);
    } catch (err) {
      updateStatus("failed");
      setError(err.message);
    }
  }

  function connectToRun(currentRunId, after) {
    eventSourceRef.current?.close();

    updateStatus(after > 0 ? "reconnecting" : "connected");

    const url =
      `${API_URL}/runs/${currentRunId}/events?after=${after}`;

    const source = new EventSource(url);

    eventSourceRef.current = source;

    source.addEventListener("message", (event) => {
      const data = JSON.parse(event.data);

      /*
        Client-side deduplication.
        If replay and live delivery overlap, the same
        logical sequence is displayed only once.
      */
      if (receivedSequences.current.has(data.sequence)) {
        return;
      }

      receivedSequences.current.add(data.sequence);

      cursorRef.current = data.sequence;
      setCursor(data.sequence);

      if (data.data?.text) {
        setReply((previous) => {
          if (!previous) {
            return data.data.text;
          }

          return `${previous} ${data.data.text}`;
        });
      }
    });

    source.addEventListener("completed", (event) => {
      const data = JSON.parse(event.data);

      cursorRef.current = data.sequence;
      setCursor(data.sequence);

      updateStatus("completed");

      source.close();
    });

    source.addEventListener("failed", (event) => {
      const data = JSON.parse(event.data);

      cursorRef.current = data.sequence;
      setCursor(data.sequence);

      updateStatus("failed");

      setError(
        data.data?.error || "Generation failed"
      );

      source.close();
    });

    source.onerror = () => {
      source.close();

      if (
        statusRef.current === "completed" ||
        statusRef.current === "failed"
      ) {
        return;
      }

      updateStatus("reconnecting");

      /*
        Reconnect using the last successfully received
        server sequence.
      */
      setTimeout(() => {
        connectToRun(
          currentRunId,
          cursorRef.current
        );
      }, 1000);
    };
  }

  return (
    <div className="app">
      <div className="chat-container">

        <header>
          <h1>Resumable Realtime Chat</h1>

          <div className={`status ${status}`}>
            <span className="status-dot"></span>
            {status}
          </div>
        </header>

        <main className="chat-box">

          <div className="user-message">
            <strong>You</strong>

            <p>
              {userMessage ||
                "Send a message to start a resumable conversation."}
            </p>
          </div>

          <div className="assistant-message">
            <strong>Assistant</strong>

            <p>
              {reply || "Waiting for a response..."}
            </p>
          </div>

        </main>

        <div className="info">
          <span>
            Run: {runId || "—"}
          </span>

          <span>
            Cursor: {cursor}
          </span>
        </div>

        {error && (
          <div className="error">
            {error}
          </div>
        )}

        <div className="input-area">

          <input
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                sendMessage();
              }
            }}
            placeholder="Type your message..."
          />

          <button onClick={sendMessage}>
            Send
          </button>

        </div>

      </div>
    </div>
  );
}

export default App;