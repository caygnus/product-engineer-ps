package com.caygnus.resumable;

import com.caygnus.resumable.dto.EventResponse;
import com.caygnus.resumable.dto.RunStatusResponse;
import com.caygnus.resumable.model.EventType;
import com.caygnus.resumable.model.RunStatus;
import com.fasterxml.jackson.databind.ObjectMapper;

import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.function.Predicate;
import java.util.function.Supplier;

/**
 * Shared helpers for SSE consumption and polling without long fixed sleeps.
 */
final class TestSupport {

    private static final ObjectMapper MAPPER = new ObjectMapper().findAndRegisterModules();
    private static final HttpClient HTTP = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(5))
            .build();

    private TestSupport() {
    }

    static RunStatusResponse awaitTerminal(Supplier<RunStatusResponse> fetch, Duration timeout) {
        long deadline = System.nanoTime() + timeout.toNanos();
        RunStatusResponse latest = null;
        while (System.nanoTime() < deadline) {
            latest = fetch.get();
            if (latest.status() == RunStatus.COMPLETED || latest.status() == RunStatus.FAILED) {
                return latest;
            }
            sleepBriefly();
        }
        throw new AssertionError("Timed out waiting for terminal run status. Last=" + latest);
    }

    static void awaitEventCountAtLeast(Supplier<RunStatusResponse> fetch, int minSequence, Duration timeout) {
        long deadline = System.nanoTime() + timeout.toNanos();
        RunStatusResponse latest = null;
        while (System.nanoTime() < deadline) {
            latest = fetch.get();
            if (latest.highestSequenceNumber() >= minSequence) {
                return;
            }
            if (latest.status() == RunStatus.FAILED || latest.status() == RunStatus.COMPLETED) {
                if (latest.highestSequenceNumber() >= minSequence) {
                    return;
                }
                throw new AssertionError(
                        "Run ended before reaching sequence " + minSequence + ". Last=" + latest
                );
            }
            sleepBriefly();
        }
        throw new AssertionError("Timed out waiting for sequence >= " + minSequence + ". Last=" + latest);
    }

    /**
     * Reads SSE until the server closes the stream (or timeout).
     */
    static List<EventResponse> readSseEvents(String baseUrl, String runId, int cursor, Duration timeout)
            throws Exception {
        return readSseEventsUntil(baseUrl, runId, cursor, events -> false, timeout);
    }

    /**
     * Reads SSE until {@code stopWhen} returns true on the accumulated sequenced events,
     * then aborts the connection (simulates client disconnect / interruption).
     */
    static List<EventResponse> readSseEventsUntil(
            String baseUrl,
            String runId,
            int cursor,
            Predicate<List<EventResponse>> stopWhen,
            Duration timeout
    ) throws Exception {
        HttpRequest request = HttpRequest.newBuilder()
                .uri(URI.create(baseUrl + "/api/runs/" + runId + "/events?cursor=" + cursor))
                .timeout(timeout)
                .header("Accept", "text/event-stream")
                .GET()
                .build();

        HttpResponse<InputStream> response = HTTP.send(request, HttpResponse.BodyHandlers.ofInputStream());
        if (response.statusCode() != 200) {
            String body = new String(response.body().readAllBytes(), StandardCharsets.UTF_8);
            throw new AssertionError("SSE request failed: HTTP " + response.statusCode() + " body=" + body);
        }

        List<EventResponse> events = new ArrayList<>();
        try (InputStream in = response.body();
             BufferedReader reader = new BufferedReader(new InputStreamReader(in, StandardCharsets.UTF_8))) {
            String eventName = null;
            StringBuilder data = new StringBuilder();
            String line;
            while ((line = reader.readLine()) != null) {
                if (line.isEmpty()) {
                    if (data.length() > 0) {
                        EventResponse parsed = tryParseEvent(data.toString());
                        if (parsed != null) {
                            events.add(parsed);
                            if (stopWhen.test(List.copyOf(events))) {
                                return events;
                            }
                        }
                    }
                    eventName = null;
                    data.setLength(0);
                    continue;
                }
                if (line.startsWith("event:")) {
                    eventName = line.substring("event:".length()).trim();
                } else if (line.startsWith("data:")) {
                    if (data.length() > 0) {
                        data.append('\n');
                    }
                    data.append(line.substring("data:".length()).trim());
                }
            }
            if (data.length() > 0) {
                EventResponse parsed = tryParseEvent(data.toString());
                if (parsed != null) {
                    events.add(parsed);
                }
            }
        }
        return events;
    }

    /**
     * Collect sequenced SSE events with client-side dedupe (drop seq &lt;= cursor / already seen).
     */
    static List<EventResponse> collectWithClientDedupe(
            String baseUrl,
            String runId,
            int cursor,
            Duration timeout
    ) throws Exception {
        List<EventResponse> raw = readSseEvents(baseUrl, runId, cursor, timeout);
        List<EventResponse> deduped = new ArrayList<>();
        int last = cursor;
        for (EventResponse event : raw) {
            if (event.sequenceNumber() <= last) {
                continue;
            }
            deduped.add(event);
            last = event.sequenceNumber();
        }
        return deduped;
    }

    static long countTextChunks(List<EventResponse> events) {
        return events.stream().filter(e -> e.eventType() == EventType.TEXT_CHUNK).count();
    }

    static EventResponse tryParseEvent(String json) {
        try {
            EventResponse response = MAPPER.readValue(json, EventResponse.class);
            if (response.sequenceNumber() > 0 && response.eventType() != null) {
                return response;
            }
            return null;
        } catch (Exception ignored) {
            return null;
        }
    }

    static void sleepBriefly() {
        try {
            Thread.sleep(15L);
        } catch (InterruptedException ex) {
            Thread.currentThread().interrupt();
            throw new AssertionError("Interrupted while polling", ex);
        }
    }
}
