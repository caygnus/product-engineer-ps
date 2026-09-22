package com.caygnus.resumable.generator;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import java.util.ArrayList;
import java.util.List;
import java.util.Objects;

/**
 * Deterministic fake reply generator used by tests, demos, and the verification benchmark.
 * Produces a fixed sequence of distinct text chunks (default 32) with an optional delay
 * and an optional failure after event N.
 */
@Component
public class FakeResponseGenerator {

    private final int chunkCount;
    private final long chunkDelayMs;

    public FakeResponseGenerator(
            @Value("${app.generator.chunk-count:32}") int chunkCount,
            @Value("${app.generator.chunk-delay-ms:200}") long chunkDelayMs
    ) {
        if (chunkCount < 1) {
            throw new IllegalArgumentException("chunkCount must be >= 1");
        }
        if (chunkDelayMs < 0) {
            throw new IllegalArgumentException("chunkDelayMs must be >= 0");
        }
        this.chunkCount = chunkCount;
        this.chunkDelayMs = chunkDelayMs;
    }

    public int getChunkCount() {
        return chunkCount;
    }

    public long getChunkDelayMs() {
        return chunkDelayMs;
    }

    /**
     * Returns the deterministic chunk texts for a full successful generation.
     */
    public List<String> chunks() {
        List<String> result = new ArrayList<>(chunkCount);
        for (int i = 1; i <= chunkCount; i++) {
            result.add(chunkText(i));
        }
        return List.copyOf(result);
    }

    /**
     * Deterministic text for the 1-based chunk index.
     */
    public String chunkText(int index) {
        if (index < 1) {
            throw new IllegalArgumentException("chunk index must be >= 1");
        }
        return "chunk-" + index + " ";
    }

    /**
     * Iterates chunks with delay. When {@code failAfterEventCount} is non-null and positive,
     * throws {@link GeneratorFailureException} after that many chunks have been yielded
     * (simulates AC5 generator failure after partial output).
     *
     * @param failAfterEventCount null or &lt;= 0 means never fail; otherwise fail after emitting that many chunks
     */
    public void generate(Integer failAfterEventCount, ChunkConsumer consumer) throws InterruptedException {
        Objects.requireNonNull(consumer, "consumer");
        int failAt = failAfterEventCount == null ? -1 : failAfterEventCount;

        for (int i = 1; i <= chunkCount; i++) {
            if (chunkDelayMs > 0) {
                Thread.sleep(chunkDelayMs);
            }
            consumer.accept(i, chunkText(i));
            if (failAt > 0 && i >= failAt) {
                throw new GeneratorFailureException(
                        "Simulated generator failure after event " + i
                );
            }
        }
    }

    @FunctionalInterface
    public interface ChunkConsumer {
        void accept(int chunkIndex, String text);
    }

    /**
     * Explicit failure used to drive AC5 without relying on opaque runtime exceptions.
     */
    public static final class GeneratorFailureException extends RuntimeException {
        public GeneratorFailureException(String message) {
            super(message);
        }
    }
}
