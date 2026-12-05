/**
 * Deterministic fake response generator.
 * Emits fixed text chunks so tests and the benchmark are reproducible.
 */

export type GeneratorOptions = {
  eventCount: number;
  failAfter: number | null;
  chunkDelayMs: number;
  signal?: AbortSignal;
};

export type GeneratorChunk = {
  index: number;
  text: string;
};

export class GeneratorFailure extends Error {
  readonly emittedCount: number;

  constructor(emittedCount: number) {
    super(`generator failed after ${emittedCount} chunk(s)`);
    this.name = "GeneratorFailure";
    this.emittedCount = emittedCount;
  }
}

/** Stable vocabulary so reconstructed replies are easy to assert. */
const WORDS = [
  "alpha",
  "bravo",
  "charlie",
  "delta",
  "echo",
  "foxtrot",
  "golf",
  "hotel",
  "india",
  "juliet",
];

export function chunkText(index: number): string {
  const word = WORDS[index % WORDS.length];
  return `${word}-${index + 1} `;
}

export function expectedText(eventCount: number): string {
  let out = "";
  for (let i = 0; i < eventCount; i++) out += chunkText(i);
  return out;
}

/**
 * Async generator that yields chunks with optional failure and abort.
 */
export async function* generateChunks(
  options: GeneratorOptions,
): AsyncGenerator<GeneratorChunk> {
  const { eventCount, failAfter, chunkDelayMs, signal } = options;

  for (let i = 0; i < eventCount; i++) {
    if (signal?.aborted) {
      throw new DOMException("generation aborted", "AbortError");
    }

    if (failAfter !== null && i >= failAfter) {
      throw new GeneratorFailure(i);
    }

    if (chunkDelayMs > 0) {
      await sleep(chunkDelayMs, signal);
    }

    yield { index: i, text: chunkText(i) };
  }
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException("generation aborted", "AbortError"));
      return;
    }
    const timer = setTimeout(resolve, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException("generation aborted", "AbortError"));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}
