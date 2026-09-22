package com.caygnus.resumable.repository;

import com.caygnus.resumable.model.Run;
import com.caygnus.resumable.model.RunStatus;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface RunRepository extends JpaRepository<Run, String> {

    List<Run> findByConversationIdOrderByCreatedAtAsc(String conversationId);

    List<Run> findByStatus(RunStatus status);
}
