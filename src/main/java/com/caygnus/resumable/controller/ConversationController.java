package com.caygnus.resumable.controller;

import com.caygnus.resumable.dto.ConversationResponse;
import com.caygnus.resumable.dto.CreateMessageRequest;
import com.caygnus.resumable.dto.RunStatusResponse;
import com.caygnus.resumable.dto.StartRunResponse;
import com.caygnus.resumable.service.ConversationService;
import com.caygnus.resumable.service.ConversationService.ConversationNotFoundException;
import com.caygnus.resumable.service.SseStreamService.RunNotFoundException;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.Map;

@RestController
@RequestMapping("/api")
public class ConversationController {

    private final ConversationService conversationService;

    public ConversationController(ConversationService conversationService) {
        this.conversationService = conversationService;
    }

    @PostMapping("/conversations")
    public ResponseEntity<ConversationResponse> createConversation() {
        return ResponseEntity.status(HttpStatus.CREATED).body(conversationService.createConversation());
    }

    @PostMapping("/conversations/{id}/messages")
    public ResponseEntity<StartRunResponse> createMessage(
            @PathVariable("id") String conversationId,
            @RequestBody CreateMessageRequest request
    ) {
        StartRunResponse response = conversationService.createMessageAndStartRun(
                conversationId,
                request == null ? null : request.content(),
                request == null ? null : request.failAfterEventCount()
        );
        return ResponseEntity.status(HttpStatus.ACCEPTED).body(response);
    }

    @GetMapping("/runs/{runId}")
    public RunStatusResponse getRun(@PathVariable String runId) {
        return conversationService.getRun(runId);
    }

    @ExceptionHandler(ConversationNotFoundException.class)
    public ResponseEntity<Map<String, String>> handleConversationNotFound(ConversationNotFoundException ex) {
        return ResponseEntity.status(HttpStatus.NOT_FOUND).body(Map.of(
                "error", "conversation_not_found",
                "message", ex.getMessage()
        ));
    }

    @ExceptionHandler(RunNotFoundException.class)
    public ResponseEntity<Map<String, String>> handleRunNotFound(RunNotFoundException ex) {
        return ResponseEntity.status(HttpStatus.NOT_FOUND).body(Map.of(
                "error", "run_not_found",
                "message", ex.getMessage()
        ));
    }

    @ExceptionHandler(IllegalArgumentException.class)
    public ResponseEntity<Map<String, String>> handleBadRequest(IllegalArgumentException ex) {
        return ResponseEntity.badRequest().body(Map.of(
                "error", "bad_request",
                "message", ex.getMessage()
        ));
    }
}
