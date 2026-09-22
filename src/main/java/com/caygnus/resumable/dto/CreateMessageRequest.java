package com.caygnus.resumable.dto;

/**
 * Request body for posting a user message and starting a run.
 *
 * @param content                  user message text
 * @param failAfterEventCount      optional; when set, generator fails after emitting that many events (AC5 demo)
 */
public record CreateMessageRequest(
        String content,
        Integer failAfterEventCount
) {
}
