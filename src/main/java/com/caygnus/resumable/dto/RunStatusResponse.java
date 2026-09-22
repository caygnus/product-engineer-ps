package com.caygnus.resumable.dto;

import com.caygnus.resumable.model.RunStatus;

import java.time.Instant;

/**
 * Run status plus durable event count for inspection endpoints.
 */
public record RunStatusResponse(
        String id,
        String conversationId,
        String messageId,
        RunStatus status,
        long eventCount,
        int highestSequenceNumber,
        Instant createdAt,
        Instant updatedAt
) {
}
