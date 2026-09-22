package com.caygnus.resumable.dto;

import com.caygnus.resumable.model.EventType;

import java.time.Instant;

/**
 * Read model for a durable streamed event.
 * {@code sequenceNumber} is the ordered position (client cursor checkpoint).
 */
public record EventResponse(
        String id,
        String runId,
        int sequenceNumber,
        EventType eventType,
        String content,
        Instant createdAt
) {
}
