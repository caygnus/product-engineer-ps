package com.caygnus.resumable.service;

import com.caygnus.resumable.dto.ConversationResponse;
import com.caygnus.resumable.dto.RunStatusResponse;
import com.caygnus.resumable.dto.StartRunResponse;
import com.caygnus.resumable.generator.FakeResponseGenerator;
import com.caygnus.resumable.generator.FakeResponseGenerator.GeneratorFailureException;
import com.caygnus.resumable.model.Conversation;
import com.caygnus.resumable.model.Event;
import com.caygnus.resumable.model.EventType;
import com.caygnus.resumable.model.Message;
import com.caygnus.resumable.model.MessageRole;
import com.caygnus.resumable.model.Run;
import com.caygnus.resumable.model.RunStatus;
import com.caygnus.resumable.repository.ConversationRepository;
import com.caygnus.resumable.repository.EventRepository;
import com.caygnus.resumable.repository.MessageRepository;
import com.caygnus.resumable.repository.RunRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.core.task.TaskExecutor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Conversation / message / run lifecycle and durable event generation.
 * Each event is persisted before it is published to SSE subscribers.
 */
@Service
public class ConversationService {

    private static final Logger log = LoggerFactory.getLogger(ConversationService.class);

    private final ConversationRepository conversationRepository;
    private final MessageRepository messageRepository;
    private final RunRepository runRepository;
    private final EventRepository eventRepository;
    private final FakeResponseGenerator generator;
    private final SseStreamService sseStreamService;
    private final TransactionTemplate transactionTemplate;
    private final TaskExecutor taskExecutor;

    public ConversationService(
            ConversationRepository conversationRepository,
            MessageRepository messageRepository,
            RunRepository runRepository,
            EventRepository eventRepository,
            FakeResponseGenerator generator,
            SseStreamService sseStreamService,
            TransactionTemplate transactionTemplate,
            @Qualifier("runGenerationExecutor") TaskExecutor taskExecutor
    ) {
        this.conversationRepository = conversationRepository;
        this.messageRepository = messageRepository;
        this.runRepository = runRepository;
        this.eventRepository = eventRepository;
        this.generator = generator;
        this.sseStreamService = sseStreamService;
        this.transactionTemplate = transactionTemplate;
        this.taskExecutor = taskExecutor;
    }

    @Transactional
    public ConversationResponse createConversation() {
        Conversation conversation = conversationRepository.save(Conversation.create());
        return new ConversationResponse(conversation.getId(), conversation.getCreatedAt());
    }

    /**
     * Persists the user message, creates a RUNNING run, and starts async generation.
     */
    public StartRunResponse createMessageAndStartRun(
            String conversationId,
            String userContent,
            Integer failAfterEventCount
    ) {
        if (userContent == null || userContent.isBlank()) {
            throw new IllegalArgumentException("Message content must not be blank");
        }

        StartRunResponse started = transactionTemplate.execute(status -> {
            Conversation conversation = conversationRepository.findById(conversationId)
                    .orElseThrow(() -> new ConversationNotFoundException(conversationId));

            Message message = messageRepository.save(
                    Message.create(conversation.getId(), MessageRole.USER, userContent.trim())
            );
            Run run = runRepository.save(Run.create(conversation.getId(), message.getId()));

            return new StartRunResponse(conversation.getId(), message.getId(), run.getId());
        });

        taskExecutor.execute(() -> generateResponseEvents(started.runId(), failAfterEventCount));
        return started;
    }

    /**
     * Generates deterministic reply events for an existing RUNNING run.
     * Persists each event before publishing; on failure marks the run FAILED permanently.
     */
    public void generateResponseEvents(String runId, Integer failAfterEventCount) {
        Run run = runRepository.findById(runId)
                .orElseThrow(() -> new SseStreamService.RunNotFoundException(runId));

        if (run.getStatus() != RunStatus.RUNNING) {
            log.warn("Skipping generation for run {} in status {}", runId, run.getStatus());
            return;
        }

        try {
            generator.generate(failAfterEventCount, (chunkIndex, text) ->
                    persistAndPublish(runId, EventType.TEXT_CHUNK, text)
            );
            completeRun(runId);
        } catch (GeneratorFailureException ex) {
            log.info("Generator failed for run {}: {}", runId, ex.getMessage());
            failRun(runId, ex.getMessage());
        } catch (InterruptedException ex) {
            Thread.currentThread().interrupt();
            log.warn("Generation interrupted for run {}", runId);
            failRun(runId, "Generation interrupted");
        } catch (RuntimeException ex) {
            log.error("Unexpected generation error for run {}", runId, ex);
            failRun(runId, ex.getMessage() == null ? "Unexpected generator error" : ex.getMessage());
        }
    }

    public RunStatusResponse getRun(String runId) {
        Run run = runRepository.findById(runId)
                .orElseThrow(() -> new SseStreamService.RunNotFoundException(runId));
        long count = eventRepository.countByRunId(runId);
        int highest = eventRepository.findMaxSequenceNumberByRunId(runId);
        return new RunStatusResponse(
                run.getId(),
                run.getConversationId(),
                run.getMessageId(),
                run.getStatus(),
                count,
                highest,
                run.getCreatedAt(),
                run.getUpdatedAt()
        );
    }

    private void completeRun(String runId) {
        transactionTemplate.executeWithoutResult(status -> {
            Run run = runRepository.findById(runId)
                    .orElseThrow(() -> new SseStreamService.RunNotFoundException(runId));
            if (run.getStatus() == RunStatus.FAILED) {
                throw new IllegalStateException("A FAILED run cannot become COMPLETED");
            }
            if (run.getStatus() == RunStatus.COMPLETED) {
                return;
            }
            Event terminal = appendEvent(runId, EventType.RUN_COMPLETED, null);
            run.markCompleted();
            runRepository.save(run);
            publishAfterCommit(terminal);
        });
    }

    private void failRun(String runId, String reason) {
        transactionTemplate.executeWithoutResult(status -> {
            Run run = runRepository.findById(runId)
                    .orElseThrow(() -> new SseStreamService.RunNotFoundException(runId));
            if (run.getStatus() == RunStatus.FAILED) {
                return;
            }
            if (run.getStatus() == RunStatus.COMPLETED) {
                throw new IllegalStateException("A COMPLETED run cannot become FAILED");
            }
            Event terminal = appendEvent(runId, EventType.RUN_FAILED, reason);
            run.markFailed();
            runRepository.save(run);
            publishAfterCommit(terminal);
        });
    }

    private void persistAndPublish(String runId, EventType type, String content) {
        transactionTemplate.executeWithoutResult(status -> {
            Event event = appendEvent(runId, type, content);
            publishAfterCommit(event);
        });
    }

    /**
     * Allocates the next sequence number as max(existing) + 1 (starting at 1)
     * and persists the event inside the current transaction.
     */
    private Event appendEvent(String runId, EventType type, String content) {
        Run run = runRepository.findById(runId)
                .orElseThrow(() -> new SseStreamService.RunNotFoundException(runId));
        if (run.getStatus() != RunStatus.RUNNING) {
            throw new IllegalStateException(
                    "Cannot append events to run " + runId + " in status " + run.getStatus()
            );
        }

        int nextSequence = eventRepository.findMaxSequenceNumberByRunId(runId) + 1;
        Event event = Event.create(runId, nextSequence, type, content);
        return eventRepository.save(event);
    }

    private void publishAfterCommit(Event event) {
        if (TransactionSynchronizationManager.isSynchronizationActive()) {
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override
                public void afterCommit() {
                    sseStreamService.publish(event);
                }
            });
        } else {
            sseStreamService.publish(event);
        }
    }

    public static class ConversationNotFoundException extends RuntimeException {
        public ConversationNotFoundException(String conversationId) {
            super("Conversation not found: " + conversationId);
        }
    }
}
