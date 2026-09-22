package com.caygnus.resumable.model;

/**
 * Lifecycle of a generated reply run.
 * A FAILED run must never transition to COMPLETED.
 */
public enum RunStatus {
    RUNNING,
    COMPLETED,
    FAILED
}
