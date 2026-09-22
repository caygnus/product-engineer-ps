package com.caygnus.resumable.dto;

import com.caygnus.resumable.model.MessageRole;

import java.time.Instant;

/**
 * Read model for a persisted message.
 */
public record MessageResponse(
        String id,
        String conversationId,
        MessageRole role,
        String content,
        Instant createdAt
) {
}
