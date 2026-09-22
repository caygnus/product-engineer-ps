package com.caygnus.resumable.dto;

import com.caygnus.resumable.model.RunStatus;

import java.time.Instant;

/**
 * Read model for a generated reply run.
 */
public record RunResponse(
        String id,
        String conversationId,
        String messageId,
        RunStatus status,
        Instant createdAt,
        Instant updatedAt
) {
}
