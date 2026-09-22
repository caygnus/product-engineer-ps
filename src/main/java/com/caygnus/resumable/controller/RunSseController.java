package com.caygnus.resumable.controller;

import com.caygnus.resumable.service.SseStreamService;
import com.caygnus.resumable.service.SseStreamService.InvalidCursorException;
import com.caygnus.resumable.service.SseStreamService.RunNotFoundException;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

import java.util.Map;

/**
 * SSE endpoint for ordered event replay and live delivery with cursor-based resume.
 */
@RestController
@RequestMapping("/api/runs")
public class RunSseController {

    private final SseStreamService sseStreamService;

    public RunSseController(SseStreamService sseStreamService) {
        this.sseStreamService = sseStreamService;
    }

    @GetMapping(path = "/{runId}/events")
    public SseEmitter streamEvents(
            @PathVariable String runId,
            @RequestParam(name = "cursor", defaultValue = "0") int cursor
    ) {
        return sseStreamService.openStream(runId, cursor);
    }

    @ExceptionHandler(InvalidCursorException.class)
    public ResponseEntity<Map<String, Object>> handleInvalidCursor(InvalidCursorException ex) {
        return ResponseEntity.status(HttpStatus.BAD_REQUEST)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of(
                        "error", "invalid_cursor",
                        "message", ex.getMessage(),
                        "recoverable", true
                ));
    }

    @ExceptionHandler(RunNotFoundException.class)
    public ResponseEntity<Map<String, String>> handleRunNotFound(RunNotFoundException ex) {
        return ResponseEntity.status(HttpStatus.NOT_FOUND)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of(
                        "error", "run_not_found",
                        "message", ex.getMessage()
                ));
    }
}