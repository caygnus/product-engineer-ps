(() => {
  "use strict";

  const els = {
    connectionState: document.getElementById("connectionState"),
    conversationId: document.getElementById("conversationId"),
    runId: document.getElementById("runId"),
    lastCursor: document.getElementById("lastCursor"),
    chat: document.getElementById("chat"),
    messageInput: document.getElementById("messageInput"),
    failEnabled: document.getElementById("failEnabled"),
    failAfter: document.getElementById("failAfter"),
    sendBtn: document.getElementById("sendBtn"),
    interruptBtn: document.getElementById("interruptBtn"),
    reconnectBtn: document.getElementById("reconnectBtn"),
  };

  /** @type {string|null} */
  let conversationId = null;
  /** @type {string|null} */
  let runId = null;
  /** Last applied sequence number (client cursor). */
  let lastCursor = 0;
  /** @type {EventSource|null} */
  let eventSource = null;
  /** @type {HTMLElement|null} */
  let assistantBubble = null;
  /** True when we intentionally closed the stream (interrupt / terminal). */
  let intentionalClose = false;

  const seenSequences = new Set();

  function setConnectionState(state) {
    els.connectionState.textContent = state;
    els.connectionState.className = "badge-value state-" + state.toLowerCase();
  }

  function setCursor(value) {
    lastCursor = value;
    els.lastCursor.textContent = String(value);
  }

  function setIds() {
    els.conversationId.textContent = conversationId || "—";
    els.runId.textContent = runId || "—";
  }

  function updateControls() {
    const streaming = eventSource != null && eventSource.readyState !== EventSource.CLOSED;
    els.interruptBtn.disabled = !streaming;
    els.reconnectBtn.disabled = runId == null || streaming;
    els.sendBtn.disabled = false;
  }

  function appendUserMessage(text) {
    const node = document.createElement("div");
    node.className = "msg user";
    node.innerHTML = '<span class="meta">You</span>';
    node.appendChild(document.createTextNode(text));
    els.chat.appendChild(node);
    els.chat.scrollTop = els.chat.scrollHeight;
  }

  function ensureAssistantBubble() {
    if (assistantBubble && assistantBubble.isConnected) {
      return assistantBubble;
    }
    assistantBubble = document.createElement("div");
    assistantBubble.className = "msg assistant";
    assistantBubble.innerHTML = '<span class="meta">Assistant</span>';
    assistantBubble.appendChild(document.createTextNode(""));
    els.chat.appendChild(assistantBubble);
    return assistantBubble;
  }

  function appendAssistantChunk(text) {
    const bubble = ensureAssistantBubble();
    bubble.appendChild(document.createTextNode(text == null ? "" : text));
    els.chat.scrollTop = els.chat.scrollHeight;
  }

  function closeEventSource(markIntentional) {
    if (eventSource == null) {
      return;
    }
    intentionalClose = Boolean(markIntentional);
    eventSource.close();
    eventSource = null;
    updateControls();
  }

  /**
   * Open SSE for the active run from the given cursor.
   * @param {number} cursor
   * @param {"CONNECTING"|"RECONNECTING"} connectingState
   */
  function openEventStream(cursor, connectingState) {
    if (!runId) {
      return;
    }

    closeEventSource(true);
    intentionalClose = false;
    setConnectionState(connectingState);
    updateControls();

    const url = "/api/runs/" + encodeURIComponent(runId) + "/events?cursor=" + encodeURIComponent(cursor);
    const source = new EventSource(url);
    eventSource = source;

    source.onopen = () => {
      if (eventSource !== source) {
        return;
      }
      setConnectionState("CONNECTED");
      updateControls();
    };

    source.addEventListener("TEXT_CHUNK", (evt) => handleSsePayload(evt));
    source.addEventListener("RUN_COMPLETED", (evt) => handleSsePayload(evt));
    source.addEventListener("RUN_FAILED", (evt) => handleSsePayload(evt));

    // Fallback for unnamed events
    source.onmessage = (evt) => handleSsePayload(evt);

    source.onerror = () => {
      if (eventSource !== source) {
        return;
      }
      // EventSource may retry automatically; we manage reconnect manually.
      source.close();
      if (eventSource === source) {
        eventSource = null;
      }
      if (!intentionalClose) {
        setConnectionState("DISCONNECTED");
      }
      updateControls();
    };

    updateControls();
  }

  function handleSsePayload(evt) {
    if (!evt.data) {
      return;
    }

    let payload;
    try {
      payload = JSON.parse(evt.data);
    } catch (err) {
      console.warn("Ignoring non-JSON SSE payload", evt.data);
      return;
    }

    // Named terminal control events from the server (run_completed / run_failed)
    // may not include sequenceNumber; still update badge if present.
    const sequenceNumber = payload.sequenceNumber;
    const eventType = payload.eventType || evt.type;

    if (typeof sequenceNumber === "number") {
      if (sequenceNumber <= lastCursor || seenSequences.has(sequenceNumber)) {
        return; // duplicate / already applied safeguard
      }
      seenSequences.add(sequenceNumber);
      setCursor(sequenceNumber);

      if (eventType === "TEXT_CHUNK") {
        appendAssistantChunk(payload.content || "");
      }
    }

    if (eventType === "RUN_COMPLETED" || evt.type === "run_completed") {
      setConnectionState("COMPLETED");
      closeEventSource(true);
      return;
    }

    if (eventType === "RUN_FAILED" || evt.type === "run_failed") {
      setConnectionState("FAILED");
      if (payload.content) {
        appendAssistantChunk("\n[failed] " + payload.content);
      }
      closeEventSource(true);
    }
  }

  async function ensureConversation() {
    if (conversationId) {
      return conversationId;
    }
    const res = await fetch("/api/conversations", { method: "POST" });
    if (!res.ok) {
      throw new Error("Failed to create conversation: HTTP " + res.status);
    }
    const body = await res.json();
    conversationId = body.id;
    setIds();
    return conversationId;
  }

  async function sendMessage() {
    const content = els.messageInput.value.trim();
    if (!content) {
      return;
    }

    els.sendBtn.disabled = true;
    try {
      const convId = await ensureConversation();

      const body = { content };
      if (els.failEnabled.checked) {
        const n = Number(els.failAfter.value);
        if (!Number.isInteger(n) || n < 1) {
          throw new Error("Fail-after N must be a positive integer");
        }
        body.failAfterEventCount = n;
      }

      closeEventSource(true);
      seenSequences.clear();
      setCursor(0);
      assistantBubble = null;
      runId = null;
      setIds();

      appendUserMessage(content);
      els.messageInput.value = "";

      const res = await fetch("/api/conversations/" + encodeURIComponent(convId) + "/messages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const errText = await res.text();
        throw new Error("Failed to start run: HTTP " + res.status + " " + errText);
      }

      const started = await res.json();
      conversationId = started.conversationId || convId;
      runId = started.runId;
      setIds();
      setCursor(0);
      openEventStream(0, "CONNECTING");
    } catch (err) {
      console.error(err);
      setConnectionState("FAILED");
      appendAssistantChunk("\n[error] " + (err && err.message ? err.message : String(err)));
    } finally {
      updateControls();
    }
  }

  function simulateInterruption() {
    if (!eventSource) {
      return;
    }
    setConnectionState("DISCONNECTED");
    closeEventSource(true);
    // Keep lastCursor and runId intact for manual reconnect.
    updateControls();
  }

  function reconnect() {
    if (!runId) {
      return;
    }
    setConnectionState("RECONNECTING");
    openEventStream(lastCursor, "RECONNECTING");
  }

  els.failEnabled.addEventListener("change", () => {
    els.failAfter.disabled = !els.failEnabled.checked;
  });

  els.sendBtn.addEventListener("click", () => {
    sendMessage();
  });

  els.messageInput.addEventListener("keydown", (evt) => {
    if (evt.key === "Enter" && !evt.shiftKey) {
      evt.preventDefault();
      sendMessage();
    }
  });

  els.interruptBtn.addEventListener("click", simulateInterruption);
  els.reconnectBtn.addEventListener("click", reconnect);

  setConnectionState("DISCONNECTED");
  setIds();
  updateControls();
})();
