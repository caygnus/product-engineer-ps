const WORDS = Array.from(
  { length: 40 },
  (_, index) => `event-${index + 1}`
);

async function* generateReply({
  failAfter = null,
  delayMs = 150,
} = {}) {
  for (let index = 0; index < WORDS.length; index++) {
    if (failAfter !== null && index >= failAfter) {
      throw new Error("Deterministic generator failure");
    }

    yield WORDS[index];

    if (delayMs > 0) {
      await new Promise((resolve) => {
        setTimeout(resolve, delayMs);
      });
    }
  }
}

module.exports = {
  generateReply,
};