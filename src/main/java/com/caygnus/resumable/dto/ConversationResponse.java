package com.caygnus.resumable.dto;

import java.time.Instant;

/**
 * Read model for a conversation (Phase 1 scaffold; used by later HTTP layer).
 */
public record ConversationResponse(
        String id,
        Instant createdAt
) {
}
