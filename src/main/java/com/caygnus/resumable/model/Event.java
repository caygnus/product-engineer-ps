package com.caygnus.resumable.model;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Id;
import jakarta.persistence.PrePersist;
import jakarta.persistence.Table;
import jakarta.persistence.UniqueConstraint;
import jakarta.validation.constraints.Min;

import java.time.Instant;
import java.util.UUID;

/**
 * Durable streamed event for a run.
 * <p>
 * {@code sequenceNumber} is 1-based and must increase strictly by +1 within a run.
 * Uniqueness of ({@code runId}, {@code sequenceNumber}) is enforced at the database level.
 */
@Entity
@Table(
        name = "events",
        uniqueConstraints = @UniqueConstraint(
                name = "uk_events_run_sequence",
                columnNames = {"run_id", "sequence_number"}
        )
)
public class Event {

    @Id
    @Column(length = 36, nullable = false, updatable = false)
    private String id;

    @Column(name = "run_id", nullable = false, length = 36, updatable = false)
    private String runId;

    /**
     * 1-based position within the run. Must start at 1 and increment by exactly 1.
     */
    @Min(1)
    @Column(name = "sequence_number", nullable = false, updatable = false)
    private int sequenceNumber;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 32, updatable = false)
    private EventType eventType;

    @Column(columnDefinition = "CLOB")
    private String content;

    @Column(nullable = false, updatable = false)
    private Instant createdAt;

    protected Event() {
        // JPA
    }

    public Event(String id, String runId, int sequenceNumber, EventType eventType, String content) {
        if (sequenceNumber < 1) {
            throw new IllegalArgumentException("sequenceNumber must be >= 1");
        }
        this.id = id;
        this.runId = runId;
        this.sequenceNumber = sequenceNumber;
        this.eventType = eventType;
        this.content = content;
    }

    public static Event create(String runId, int sequenceNumber, EventType eventType, String content) {
        return new Event(UUID.randomUUID().toString(), runId, sequenceNumber, eventType, content);
    }

    @PrePersist
    void onCreate() {
        if (id == null) {
            id = UUID.randomUUID().toString();
        }
        if (createdAt == null) {
            createdAt = Instant.now();
        }
        if (sequenceNumber < 1) {
            throw new IllegalStateException("sequenceNumber must be >= 1");
        }
    }

    public String getId() {
        return id;
    }

    public String getRunId() {
        return runId;
    }

    public int getSequenceNumber() {
        return sequenceNumber;
    }

    public EventType getEventType() {
        return eventType;
    }

    public String getContent() {
        return content;
    }

    public Instant getCreatedAt() {
        return createdAt;
    }
}
