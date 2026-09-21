const http = require("http");

const runId = "11666360-e54e-47f0-94ba-909cb9a58dc1";

let lastSequence = 0;
let reconnectCount = 0;
let intentionallyDisconnected = false;

const receivedSequences = new Set();
const receivedMessageSequences = new Set();

function connect(after) {
  console.log(`\nCONNECTING: after=${after}`);

  const req = http.get(
    `http://localhost:3000/runs/${runId}/events?after=${after}`,
    (res) => {
      let buffer = "";

      res.setEncoding("utf8");

      res.on("data", (chunk) => {
        buffer += chunk;

        const parts = buffer.split("\n\n");
        buffer = parts.pop();

        for (const part of parts) {
          const dataLine = part
            .split("\n")
            .find((line) => line.startsWith("data:"));

          if (!dataLine) continue;

          try {
            const event = JSON.parse(
              dataLine.replace(/^data:\s*/, "")
            );

            const sequence = event.sequence;
            const type = event.type;

            console.log(
              `EVENT sequence=${sequence}, type=${type}`
            );

            if (receivedSequences.has(sequence)) {
              console.log(`DUPLICATE EVENT: ${sequence}`);
            } else {
              receivedSequences.add(sequence);
            }

            if (type === "message") {
              receivedMessageSequences.add(sequence);
            }

            lastSequence = Math.max(
              lastSequence,
              sequence
            );

            // Intentionally disconnect after event 8.
            // This simulates a lost connection.
            if (
              sequence === 8 &&
              !intentionallyDisconnected
            ) {
              intentionallyDisconnected = true;

              console.log(
                "\n--- SIMULATING CONNECTION DROP ---"
              );

              req.destroy();

              setTimeout(() => {
                reconnectCount++;
                connect(lastSequence);
              }, 1000);
            }

            if (type === "completed") {
              printResults();
            }

            if (type === "failed") {
              console.log("\nRUN FAILED");
              printResults();
            }
          } catch (error) {
            console.error(
              "Invalid SSE data:",
              error.message
            );
          }
        }
      });

      res.on("end", () => {
        console.log("SSE connection ended.");
      });
    }
  );

  req.on("error", (error) => {
    if (
      !error.message.includes("socket hang up") &&
      !error.message.includes("ECONNRESET")
    ) {
      console.error("Connection error:", error.message);
    }
  });
}

function printResults() {
  const sequences = [...receivedSequences].sort(
    (a, b) => a - b
  );

  const messageSequences = [
    ...receivedMessageSequences,
  ].sort((a, b) => a - b);

  const missingMessages = [];

  for (let i = 1; i <= 40; i++) {
    if (!receivedMessageSequences.has(i)) {
      missingMessages.push(i);
    }
  }

  const duplicateCount =
    sequences.length - receivedSequences.size;

  console.log("\n================================");
  console.log("       BENCHMARK RESULTS");
  console.log("================================");

  console.log(
    `Text events received: ${messageSequences.length}`
  );

  console.log(
    `Completed/failed events: ${
      receivedSequences.has(41) ? 1 : 0
    }`
  );

  console.log(
    `Total unique events: ${receivedSequences.size}`
  );

  console.log(
    `First sequence: ${sequences[0]}`
  );

  console.log(
    `Last sequence: ${sequences[sequences.length - 1]}`
  );

  console.log(
    `Missing text events: ${missingMessages.length}`
  );

  console.log(
    `Duplicate events: ${duplicateCount}`
  );

  console.log(
    `Reconnects: ${reconnectCount}`
  );

  console.log(
    `Missing event numbers: ${
      missingMessages.length
        ? missingMessages.join(", ")
        : "none"
    }`
  );

  console.log(
    `Final state: ${
      receivedSequences.has(41)
        ? "completed"
        : "incomplete"
    }`
  );

  console.log("================================\n");

  process.exit(0);
}

connect(0);