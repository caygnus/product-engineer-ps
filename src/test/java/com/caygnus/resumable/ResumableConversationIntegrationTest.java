package com.caygnus.resumable;

import com.caygnus.resumable.dto.ConversationResponse;
import com.caygnus.resumable.dto.CreateMessageRequest;
import com.caygnus.resumable.dto.EventResponse;
import com.caygnus.resumable.dto.RunStatusResponse;
import com.caygnus.resumable.dto.StartRunResponse;
import com.caygnus.resumable.model.Event;
import com.caygnus.resumable.model.EventType;
import com.caygnus.resumable.model.Run;
import com.caygnus.resumable.model.RunStatus;
import com.caygnus.resumable.repository.EventRepository;
import com.caygnus.resumable.repository.RunRepository;
import com.caygnus.resumable.service.ConversationService;
import org.junit.jupiter.api.MethodOrderer;
import org.junit.jupiter.api.Order;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.TestMethodOrder;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.builder.SpringApplicationBuilder;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.client.TestRestTemplate;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.context.ConfigurableApplicationContext;
import org.springframework.core.ParameterizedTypeReference;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;

import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@TestMethodOrder(MethodOrderer.OrderAnnotation.class)
class ResumableConversationIntegrationTest {

    private static final Duration TIMEOUT = Duration.ofSeconds(20);

    @LocalServerPort
    private int port;

    @Autowired
    private TestRestTemplate restTemplate;

    @Autowired
    private EventRepository eventRepository;

    @Autowired
    private RunRepository runRepository;

    @Autowired
    private ConversationService conversationService;

    private String baseUrl() {
        return "http://localhost:" + port;
    }

    @Test
    @Order(1)
    void ac1_orderedLiveStream() throws Exception {
        StartRunResponse started = startRun("AC1 ordered live stream", null);
        RunStatusResponse terminal = TestSupport.awaitTerminal(
                () -> conversationService.getRun(started.runId()),
                TIMEOUT
        );

        assertEquals(RunStatus.COMPLETED, terminal.status());

        List<Event> stored = eventRepository.findByRunIdOrderBySequenceNumberAsc(started.runId());
        assertFalse(stored.isEmpty());

        int expected = 1;
        for (Event event : stored) {
            assertEquals(expected, event.getSequenceNumber(), "sequence must increase strictly by +1");
            expected++;
        }

        List<Event> textChunks = stored.stream()
                .filter(e -> e.getEventType() == EventType.TEXT_CHUNK)
                .toList();
        assertEquals(32, textChunks.size());
        assertEquals(EventType.RUN_COMPLETED, stored.get(stored.size() - 1).getEventType());

        List<EventResponse> live = TestSupport.readSseEvents(baseUrl(), started.runId(), 0, TIMEOUT);
        assertEquals(
                stored.stream().map(Event::getSequenceNumber).toList(),
                live.stream().map(EventResponse::sequenceNumber).toList(),
                "SSE from cursor 0 must match durable history order"
        );
    }

    @Test
    @Order(2)
    void ac2_missedEventRecovery_replayAfterCursor() throws Exception {
        StartRunResponse started = startRun("AC2 replay after cursor", null);
        TestSupport.awaitTerminal(() -> conversationService.getRun(started.runId()), TIMEOUT);

        List<Event> all = eventRepository.findByRunIdOrderBySequenceNumberAsc(started.runId());
        int highest = all.get(all.size() - 1).getSequenceNumber();
        assertTrue(highest > 5);

        List<EventResponse> replayed = TestSupport.readSseEvents(baseUrl(), started.runId(), 5, TIMEOUT);
        List<Integer> sequences = replayed.stream().map(EventResponse::sequenceNumber).toList();

        assertFalse(sequences.isEmpty());
        assertEquals(6, sequences.getFirst().intValue());
        assertTrue(sequences.stream().noneMatch(seq -> seq <= 5), "must not replay sequences <= cursor");
        assertEquals(
                all.stream().map(Event::getSequenceNumber).filter(seq -> seq > 5).toList(),
                sequences
        );
        assertEquals(highest, sequences.getLast().intValue());
    }

    @Test
    @Order(3)
    void ac3_replayLiveOverlap_deduplicates() throws Exception {
        StartRunResponse started = startRun("AC3 overlap dedupe", null);
        String runId = started.runId();

        // Consume first connection until 10 TEXT_CHUNKs, then abort (simulates drop mid-run).
        List<EventResponse> firstPass = TestSupport.readSseEventsUntil(
                baseUrl(),
                runId,
                0,
                events -> TestSupport.countTextChunks(events) >= 10,
                TIMEOUT
        );
        int interruptCursor = firstPass.stream()
                .filter(e -> e.eventType() == EventType.TEXT_CHUNK)
                .mapToInt(EventResponse::sequenceNumber)
                .max()
                .orElseThrow();
        assertTrue(interruptCursor >= 10);

        // Reconnect while generation may still be running (or after it finishes).
        List<EventResponse> secondPass = TestSupport.collectWithClientDedupe(
                baseUrl(),
                runId,
                interruptCursor,
                TIMEOUT
        );

        Set<Integer> secondSeq = new HashSet<>();
        for (EventResponse event : secondPass) {
            assertTrue(
                    event.sequenceNumber() > interruptCursor,
                    "reconnect must not re-emit seq <= cursor: " + event.sequenceNumber()
            );
            assertTrue(
                    secondSeq.add(event.sequenceNumber()),
                    "duplicate sequence on reconnect stream: " + event.sequenceNumber()
            );
        }

        RunStatusResponse terminal = TestSupport.awaitTerminal(
                () -> conversationService.getRun(runId),
                TIMEOUT
        );
        assertEquals(RunStatus.COMPLETED, terminal.status());

        List<Event> durable = eventRepository.findByRunIdOrderBySequenceNumberAsc(runId);
        List<Integer> expectedAfter = durable.stream()
                .map(Event::getSequenceNumber)
                .filter(seq -> seq > interruptCursor)
                .toList();
        assertEquals(expectedAfter, secondPass.stream().map(EventResponse::sequenceNumber).toList());

        Set<Integer> merged = new HashSet<>();
        firstPass.forEach(e -> merged.add(e.sequenceNumber()));
        secondPass.forEach(e -> assertTrue(merged.add(e.sequenceNumber()), "overlap introduced duplicate"));
        assertEquals(durable.size(), merged.size());
    }

    @Test
    @Order(4)
    void ac4_serviceRestartRecovery() throws Exception {
        Path tempDir = Files.createTempDirectory("caygnus-ac4-");
        Path dbFile = tempDir.resolve("restart_db");
        String jdbcUrl = "jdbc:h2:file:" + dbFile.toAbsolutePath() + ";DB_CLOSE_DELAY=-1;AUTO_SERVER=FALSE";

        String runId;
        int eventCountBefore;

        // Command-line args beat test application.properties (avoid wiping the shared mem DB).
        String[] restartProps = {
                "--spring.datasource.url=" + jdbcUrl,
                "--spring.datasource.driver-class-name=org.h2.Driver",
                "--spring.datasource.username=sa",
                "--spring.datasource.password=",
                "--spring.jpa.hibernate.ddl-auto=update",
                "--spring.jpa.open-in-view=false",
                "--spring.main.web-application-type=servlet",
                "--server.port=0",
                "--app.generator.chunk-count=32",
                "--app.generator.chunk-delay-ms=0",
                "--spring.h2.console.enabled=false"
        };

        ConfigurableApplicationContext first = new SpringApplicationBuilder(ResumableConversationApplication.class)
                .run(restartProps);
        try {
            ConversationService service = first.getBean(ConversationService.class);
            EventRepository events = first.getBean(EventRepository.class);
            int localPort = Integer.parseInt(first.getEnvironment().getProperty("local.server.port"));

            ConversationResponse conversation = service.createConversation();
            StartRunResponse started = service.createMessageAndStartRun(
                    conversation.id(),
                    "AC4 restart",
                    null
            );
            runId = started.runId();
            TestSupport.awaitTerminal(() -> service.getRun(runId), TIMEOUT);
            eventCountBefore = (int) events.countByRunId(runId);
            assertTrue(eventCountBefore >= 32);

            List<EventResponse> before = TestSupport.readSseEvents(
                    "http://localhost:" + localPort,
                    runId,
                    5,
                    TIMEOUT
            );
            assertTrue(before.stream().allMatch(e -> e.sequenceNumber() > 5));
        } finally {
            first.close();
        }

        ConfigurableApplicationContext second = new SpringApplicationBuilder(ResumableConversationApplication.class)
                .run(restartProps);
        try {
            ConversationService service = second.getBean(ConversationService.class);
            EventRepository events = second.getBean(EventRepository.class);
            RunRepository runs = second.getBean(RunRepository.class);
            int localPort = Integer.parseInt(second.getEnvironment().getProperty("local.server.port"));

            Run run = runs.findById(runId).orElseThrow();
            assertEquals(RunStatus.COMPLETED, run.getStatus());
            assertEquals(eventCountBefore, events.countByRunId(runId));

            List<Event> durable = events.findByRunIdAndSequenceNumberGreaterThanOrderBySequenceNumberAsc(runId, 5);
            assertFalse(durable.isEmpty());
            assertEquals(6, durable.getFirst().getSequenceNumber());

            RunStatusResponse status = service.getRun(runId);
            assertEquals(RunStatus.COMPLETED, status.status());
            assertEquals(eventCountBefore, status.eventCount());

            List<EventResponse> afterRestart = TestSupport.readSseEvents(
                    "http://localhost:" + localPort,
                    runId,
                    5,
                    TIMEOUT
            );
            assertEquals(
                    durable.stream().map(Event::getSequenceNumber).toList(),
                    afterRestart.stream().map(EventResponse::sequenceNumber).toList()
            );
        } finally {
            second.close();
        }
    }

    @Test
    @Order(5)
    void ac5_generationFailure_neverCompletes() {
        StartRunResponse started = startRun("AC5 generator failure", 5);
        RunStatusResponse terminal = TestSupport.awaitTerminal(
                () -> conversationService.getRun(started.runId()),
                TIMEOUT
        );

        assertEquals(RunStatus.FAILED, terminal.status());

        List<Event> stored = eventRepository.findByRunIdOrderBySequenceNumberAsc(started.runId());
        List<Event> textChunks = stored.stream()
                .filter(e -> e.getEventType() == EventType.TEXT_CHUNK)
                .toList();
        assertEquals(5, textChunks.size());
        for (int i = 0; i < 5; i++) {
            assertEquals(i + 1, textChunks.get(i).getSequenceNumber());
        }
        assertEquals(EventType.RUN_FAILED, stored.getLast().getEventType());

        Run run = runRepository.findById(started.runId()).orElseThrow();
        assertEquals(RunStatus.FAILED, run.getStatus());
        assertThrows(IllegalStateException.class, run::markCompleted);

        Run reloaded = runRepository.findById(started.runId()).orElseThrow();
        assertEquals(RunStatus.FAILED, reloaded.getStatus());
        assertThrows(IllegalStateException.class, reloaded::markCompleted);
    }

    @Test
    @Order(6)
    void ac6_unknownOrStaleCursor_returnsRecoverableBadRequest() {
        StartRunResponse started = startRun("AC6 stale cursor", null);
        TestSupport.awaitTerminal(() -> conversationService.getRun(started.runId()), TIMEOUT);

        org.springframework.http.HttpHeaders headers = new org.springframework.http.HttpHeaders();
        headers.setAccept(java.util.List.of(org.springframework.http.MediaType.APPLICATION_JSON));

        ResponseEntity<Map<String, Object>> response = restTemplate.exchange(
                "/api/runs/{runId}/events?cursor=999",
                HttpMethod.GET,
                new HttpEntity<>(headers),
                new ParameterizedTypeReference<>() {
                },
                started.runId()
        );

        assertEquals(HttpStatus.BAD_REQUEST, response.getStatusCode());
        assertNotNull(response.getBody());
        assertEquals("invalid_cursor", response.getBody().get("error"));
        assertEquals(Boolean.TRUE, response.getBody().get("recoverable"));
        assertNotNull(response.getBody().get("message"));
    }

    private StartRunResponse startRun(String content, Integer failAfterEventCount) {
        ResponseEntity<ConversationResponse> conversation = restTemplate.postForEntity(
                "/api/conversations",
                null,
                ConversationResponse.class
        );
        assertEquals(HttpStatus.CREATED, conversation.getStatusCode());
        assertNotNull(conversation.getBody());

        ResponseEntity<StartRunResponse> started = restTemplate.postForEntity(
                "/api/conversations/" + conversation.getBody().id() + "/messages",
                new CreateMessageRequest(content, failAfterEventCount),
                StartRunResponse.class
        );
        assertEquals(HttpStatus.ACCEPTED, started.getStatusCode());
        assertNotNull(started.getBody());
        assertNotNull(started.getBody().runId());
        return started.getBody();
    }
}
