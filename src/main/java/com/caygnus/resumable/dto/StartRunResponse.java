package com.caygnus.resumable.dto;

/**
 * Response when a user message starts a generated reply run.
 */
public record StartRunResponse(
        String conversationId,
        String messageId,
        String runId
) {
}
