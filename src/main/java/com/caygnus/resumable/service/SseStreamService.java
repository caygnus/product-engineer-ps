package com.caygnus.resumable.service;

import com.caygnus.resumable.dto.EventResponse;
import com.caygnus.resumable.model.Event;
import com.caygnus.resumable.model.EventType;
import com.caygnus.resumable.model.Run;
import com.caygnus.resumable.model.RunStatus;
import com.caygnus.resumable.repository.EventRepository;
import com.caygnus.resumable.repository.RunRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Service;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

import java.io.IOException;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CopyOnWriteArraySet;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * Owns SSE connection lifecycle: stale-cursor validation, durable replay, live fan-out,
 * and deduplication across the replay → live transition.
 */
@Service
public class SseStreamService {

    private static final Logger log = LoggerFactory.getLogger(SseStreamService.class);
    private static final long SSE_TIMEOUT_MS = 0L; // no timeout; client or terminal event closes

    private final EventRepository eventRepository;
    private final RunRepository runRepository;

    /** Live subscribers keyed by run id. */
    private final Map<String, Set<Subscriber>> subscribersByRunId = new ConcurrentHashMap<>();

    public SseStreamService(EventRepository eventRepository, RunRepository runRepository) {
        this.eventRepository = eventRepository;
        this.runRepository = runRepository;
    }

    /**
     * Open an SSE stream for {@code runId} starting after {@code cursor}.
     *
     * @throws InvalidCursorException when cursor is negative or ahead of known history
     * @throws RunNotFoundException   when the run does not exist
     */
    public SseEmitter openStream(String runId, int cursor) {
        Run run = runRepository.findById(runId)
                .orElseThrow(() -> new RunNotFoundException(runId));

        int highest = eventRepository.findMaxSequenceNumberByRunId(runId);
        if (cursor < 0 || cursor > highest) {
            throw new InvalidCursorException(
                    "Invalid cursor " + cursor + " for run " + runId
                            + " (highest sequence number is " + highest + ")"
            );
        }

        SseEmitter emitter = new SseEmitter(SSE_TIMEOUT_MS);
        Subscriber subscriber = new Subscriber(emitter, cursor);

        // Register before replay so live events that arrive during replay are buffered
        // through the same dedupe path (seq <= lastDelivered are skipped).
        if (run.getStatus() == RunStatus.RUNNING) {
            subscribersByRunId
                    .computeIfAbsent(runId, ignored -> new CopyOnWriteArraySet<>())
                    .add(subscriber);
        }

        emitter.onCompletion(() -> removeSubscriber(runId, subscriber));
        emitter.onTimeout(() -> removeSubscriber(runId, subscriber));
        emitter.onError(ex -> removeSubscriber(runId, subscriber));

        try {
            replay(runId, cursor, subscriber);

            Run current = runRepository.findById(runId).orElse(run);
            if (current.getStatus() != RunStatus.RUNNING) {
                sendTerminalIfNeeded(subscriber, current.getStatus());
                completeQuietly(emitter);
                removeSubscriber(runId, subscriber);
            }
        } catch (IOException ex) {
            log.debug("SSE client disconnected during replay for run {}: {}", runId, ex.toString());
            removeSubscriber(runId, subscriber);
            completeQuietly(emitter);
        }

        return emitter;
    }

    /**
     * Fan-out a durable event to live subscribers. Skips sequence numbers already delivered
     * to that connection (replay/live overlap safety).
     */
    public void publish(Event event) {
        Set<Subscriber> subscribers = subscribersByRunId.get(event.getRunId());
        if (subscribers == null || subscribers.isEmpty()) {
            return;
        }

        EventResponse payload = toResponse(event);
        for (Subscriber subscriber : subscribers) {
            if (!subscriber.tryAdvance(event.getSequenceNumber())) {
                continue;
            }
            try {
                sendEvent(subscriber.emitter(), payload);
                if (isTerminal(event.getEventType())) {
                    completeQuietly(subscriber.emitter());
                    removeSubscriber(event.getRunId(), subscriber);
                }
            } catch (IOException ex) {
                log.debug("Failed to push event {} to subscriber: {}", event.getId(), ex.toString());
                removeSubscriber(event.getRunId(), subscriber);
                completeQuietly(subscriber.emitter());
            }
        }
    }

    /**
     * Notify live subscribers that a run reached a terminal state without a persisted
     * terminal event (defensive path). Prefer publishing a persisted RUN_COMPLETED / RUN_FAILED event.
     */
    public void publishTerminal(String runId, RunStatus status) {
        Set<Subscriber> subscribers = subscribersByRunId.get(runId);
        if (subscribers == null || subscribers.isEmpty()) {
            return;
        }
        for (Subscriber subscriber : List.copyOf(subscribers)) {
            try {
                sendTerminalIfNeeded(subscriber, status);
            } catch (IOException ex) {
                log.debug("Failed to push terminal for run {}: {}", runId, ex.toString());
            } finally {
                completeQuietly(subscriber.emitter());
                removeSubscriber(runId, subscriber);
            }
        }
    }

    private void replay(String runId, int cursor, Subscriber subscriber) throws IOException {
        List<Event> historical = eventRepository
                .findByRunIdAndSequenceNumberGreaterThanOrderBySequenceNumberAsc(runId, cursor);
        for (Event event : historical) {
            if (!subscriber.tryAdvance(event.getSequenceNumber())) {
                continue;
            }
            sendEvent(subscriber.emitter(), toResponse(event));
            if (isTerminal(event.getEventType())) {
                return;
            }
        }
    }

    private void sendTerminalIfNeeded(Subscriber subscriber, RunStatus status) throws IOException {
        if (status == RunStatus.RUNNING) {
            return;
        }
        String name = status == RunStatus.COMPLETED ? "run_completed" : "run_failed";
        subscriber.emitter().send(SseEmitter.event()
                .name(name)
                .data(Map.of(
                        "runStatus", status.name(),
                        "lastSequenceNumber", subscriber.lastDelivered().get()
                ), MediaType.APPLICATION_JSON));
    }

    private static void sendEvent(SseEmitter emitter, EventResponse payload) throws IOException {
        emitter.send(SseEmitter.event()
                .id(String.valueOf(payload.sequenceNumber()))
                .name(payload.eventType().name())
                .data(payload, MediaType.APPLICATION_JSON));
    }

    private void removeSubscriber(String runId, Subscriber subscriber) {
        Set<Subscriber> subscribers = subscribersByRunId.get(runId);
        if (subscribers == null) {
            return;
        }
        subscribers.remove(subscriber);
        if (subscribers.isEmpty()) {
            subscribersByRunId.remove(runId, subscribers);
        }
    }

    private static void completeQuietly(SseEmitter emitter) {
        try {
            emitter.complete();
        } catch (Exception ignored) {
            // already completed/closed
        }
    }

    private static boolean isTerminal(EventType type) {
        return type == EventType.RUN_COMPLETED || type == EventType.RUN_FAILED;
    }

    private static EventResponse toResponse(Event event) {
        return new EventResponse(
                event.getId(),
                event.getRunId(),
                event.getSequenceNumber(),
                event.getEventType(),
                event.getContent(),
                event.getCreatedAt()
        );
    }

    /**
     * Tracks the highest sequence number delivered on one SSE connection.
     */
    static final class Subscriber {
        private final SseEmitter emitter;
        private final AtomicInteger lastDelivered;

        Subscriber(SseEmitter emitter, int cursor) {
            this.emitter = emitter;
            this.lastDelivered = new AtomicInteger(cursor);
        }

        SseEmitter emitter() {
            return emitter;
        }

        AtomicInteger lastDelivered() {
            return lastDelivered;
        }

        /**
         * @return true if {@code sequenceNumber} is strictly newer than last delivered
         */
        boolean tryAdvance(int sequenceNumber) {
            while (true) {
                int current = lastDelivered.get();
                if (sequenceNumber <= current) {
                    return false;
                }
                if (lastDelivered.compareAndSet(current, sequenceNumber)) {
                    return true;
                }
            }
        }
    }

    public static class InvalidCursorException extends RuntimeException {
        public InvalidCursorException(String message) {
            super(message);
        }
    }

    public static class RunNotFoundException extends RuntimeException {
        public RunNotFoundException(String runId) {
            super("Run not found: " + runId);
        }
    }
}
