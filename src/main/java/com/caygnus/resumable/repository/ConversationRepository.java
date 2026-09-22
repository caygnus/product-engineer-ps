package com.caygnus.resumable.repository;

import com.caygnus.resumable.model.Conversation;
import org.springframework.data.jpa.repository.JpaRepository;

public interface ConversationRepository extends JpaRepository<Conversation, String> {
}
