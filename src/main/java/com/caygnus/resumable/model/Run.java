package com.caygnus.resumable.model;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Id;
import jakarta.persistence.PrePersist;
import jakarta.persistence.PreUpdate;
import jakarta.persistence.Table;

import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "runs")
public class Run {

    @Id
    @Column(length = 36, nullable = false, updatable = false)
    private String id;

    @Column(nullable = false, length = 36, updatable = false)
    private String conversationId;

    /**
     * Optional link to the user message that started this run.
     */
    @Column(length = 36, updatable = false)
    private String messageId;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 32)
    private RunStatus status;

    @Column(nullable = false, updatable = false)
    private Instant createdAt;

    @Column(nullable = false)
    private Instant updatedAt;

    protected Run() {
        // JPA
    }

    public Run(String id, String conversationId, String messageId, RunStatus status) {
        this.id = id;
        this.conversationId = conversationId;
        this.messageId = messageId;
        this.status = status;
    }

    public static Run create(String conversationId, String messageId) {
        return new Run(UUID.randomUUID().toString(), conversationId, messageId, RunStatus.RUNNING);
    }

    @PrePersist
    void onCreate() {
        if (id == null) {
            id = UUID.randomUUID().toString();
        }
        Instant now = Instant.now();
        if (createdAt == null) {
            createdAt = now;
        }
        if (updatedAt == null) {
            updatedAt = now;
        }
        if (status == null) {
            status = RunStatus.RUNNING;
        }
    }

    @PreUpdate
    void onUpdate() {
        updatedAt = Instant.now();
    }

    public void markCompleted() {
        if (this.status == RunStatus.FAILED) {
            throw new IllegalStateException("A FAILED run cannot become COMPLETED");
        }
        this.status = RunStatus.COMPLETED;
    }

    public void markFailed() {
        this.status = RunStatus.FAILED;
    }

    public String getId() {
        return id;
    }

    public String getConversationId() {
        return conversationId;
    }

    public String getMessageId() {
        return messageId;
    }

    public RunStatus getStatus() {
        return status;
    }

    public Instant getCreatedAt() {
        return createdAt;
    }

    public Instant getUpdatedAt() {
        return updatedAt;
    }
}
