package com.caygnus.resumable;

import com.caygnus.resumable.dto.ConversationResponse;
import com.caygnus.resumable.dto.CreateMessageRequest;
import com.caygnus.resumable.dto.EventResponse;
import com.caygnus.resumable.dto.RunStatusResponse;
import com.caygnus.resumable.dto.StartRunResponse;
import com.caygnus.resumable.model.EventType;
import com.caygnus.resumable.model.RunStatus;
import com.caygnus.resumable.service.ConversationService;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.client.TestRestTemplate;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.test.context.TestPropertySource;

import java.time.Duration;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.stream.Collectors;
import java.util.stream.IntStream;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;

/**
 * Correctness benchmark: ≥30 ordered events, mid-stream interrupt + reconnect,
 * zero missing and zero duplicate TEXT_CHUNK events, final status COMPLETED.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@TestPropertySource(properties = {
        "app.generator.chunk-count=32",
        "app.generator.chunk-delay-ms=25"
})
class VerificationBenchmarkTest {

    private static final int EXPECTED_TEXT_EVENTS = 32;
    private static final int INTERRUPT_AFTER = 12;
    private static final Duration TIMEOUT = Duration.ofSeconds(30);

    @LocalServerPort
    private int port;

    @Autowired
    private TestRestTemplate restTemplate;

    @Autowired
    private ConversationService conversationService;

    @Test
    void verificationBenchmark_interruptAndReconnect_zeroGapsZeroDupes() throws Exception {
        ResponseEntity<ConversationResponse> conversation = restTemplate.postForEntity(
                "/api/conversations",
                null,
                ConversationResponse.class
        );
        assertEquals(HttpStatus.CREATED, conversation.getStatusCode());
        assertNotNull(conversation.getBody());

        ResponseEntity<StartRunResponse> started = restTemplate.postForEntity(
                "/api/conversations/" + conversation.getBody().id() + "/messages",
                new CreateMessageRequest("benchmark message", null),
                StartRunResponse.class
        );
        assertEquals(HttpStatus.ACCEPTED, started.getStatusCode());
        assertNotNull(started.getBody());
        String runId = started.getBody().runId();
        String baseUrl = "http://localhost:" + port;

        // Live stream until event #12, then abort connection (network interruption).
        List<EventResponse> beforeInterrupt = TestSupport.readSseEventsUntil(
                baseUrl,
                runId,
                0,
                events -> TestSupport.countTextChunks(events) >= INTERRUPT_AFTER,
                TIMEOUT
        );
        int lastCursor = beforeInterrupt.stream()
                .filter(e -> e.eventType() == EventType.TEXT_CHUNK)
                .mapToInt(EventResponse::sequenceNumber)
                .max()
                .orElse(0);
        assertEquals(INTERRUPT_AFTER, lastCursor, "interrupt cursor should be around event #12");

        // Reconnect from saved cursor while remaining events are live or already persisted.
        List<EventResponse> afterReconnect = TestSupport.collectWithClientDedupe(
                baseUrl,
                runId,
                lastCursor,
                TIMEOUT
        );

        RunStatusResponse terminal = TestSupport.awaitTerminal(
                () -> conversationService.getRun(runId),
                TIMEOUT
        );

        Set<Integer> receivedTextSeq = new HashSet<>();
        for (EventResponse event : beforeInterrupt) {
            if (event.eventType() == EventType.TEXT_CHUNK) {
                receivedTextSeq.add(event.sequenceNumber());
            }
        }

        long reconnectDupes = 0;
        Set<Integer> reconnectSeen = new HashSet<>();
        for (EventResponse event : afterReconnect) {
            if (event.eventType() != EventType.TEXT_CHUNK) {
                continue;
            }
            if (event.sequenceNumber() <= lastCursor) {
                reconnectDupes++;
                continue;
            }
            if (!reconnectSeen.add(event.sequenceNumber())) {
                reconnectDupes++;
            }
            receivedTextSeq.add(event.sequenceNumber());
        }

        int expectedEvents = EXPECTED_TEXT_EVENTS;
        int receivedEvents = receivedTextSeq.size();
        int uniqueEvents = receivedTextSeq.size();
        long missingEvents = IntStream.rangeClosed(1, expectedEvents)
                .filter(seq -> !receivedTextSeq.contains(seq))
                .count();
        long duplicateEvents = reconnectDupes
                + beforeInterrupt.stream()
                .filter(e -> e.eventType() == EventType.TEXT_CHUNK)
                .collect(Collectors.groupingBy(EventResponse::sequenceNumber, Collectors.counting()))
                .values()
                .stream()
                .filter(c -> c > 1)
                .count();
        RunStatus finalRunStatus = terminal.status();

        System.out.println();
        System.out.println("======== Verification Benchmark Summary ========");
        System.out.println("runId           = " + runId);
        System.out.println("interruptCursor = " + lastCursor);
        System.out.println("expectedEvents  = " + expectedEvents);
        System.out.println("receivedEvents  = " + receivedEvents);
        System.out.println("uniqueEvents    = " + uniqueEvents);
        System.out.println("missingEvents   = " + missingEvents);
        System.out.println("duplicateEvents = " + duplicateEvents);
        System.out.println("finalRunStatus  = " + finalRunStatus);
        System.out.println("================================================");
        System.out.println();

        assertEquals(expectedEvents, receivedEvents, "receivedEvents");
        assertEquals(expectedEvents, uniqueEvents, "uniqueEvents");
        assertEquals(0L, missingEvents, "missingEvents");
        assertEquals(0L, duplicateEvents, "duplicateEvents");
        assertEquals(RunStatus.COMPLETED, finalRunStatus, "finalRunStatus");
    }
}
