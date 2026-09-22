package com.caygnus.resumable.repository;

import com.caygnus.resumable.model.Event;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.List;
import java.util.Optional;

public interface EventRepository extends JpaRepository<Event, String> {

    List<Event> findByRunIdOrderBySequenceNumberAsc(String runId);

    /**
     * Resume from a client cursor: return every event after {@code cursor} for the run.
     * Cursor is the last sequence number the client already applied (0 means from the start).
     */
    List<Event> findByRunIdAndSequenceNumberGreaterThanOrderBySequenceNumberAsc(
            String runId,
            int sequenceNumber
    );

    Optional<Event> findByRunIdAndSequenceNumber(String runId, int sequenceNumber);

    @Query("select coalesce(max(e.sequenceNumber), 0) from Event e where e.runId = :runId")
    int findMaxSequenceNumberByRunId(@Param("runId") String runId);

    boolean existsByRunIdAndSequenceNumber(String runId, int sequenceNumber);

    long countByRunId(String runId);
}
