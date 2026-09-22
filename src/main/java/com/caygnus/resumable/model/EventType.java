package com.caygnus.resumable.model;

/**
 * Type of a durable streamed event within a run.
 */
public enum EventType {
    TEXT_CHUNK,
    RUN_COMPLETED,
    RUN_FAILED
}
