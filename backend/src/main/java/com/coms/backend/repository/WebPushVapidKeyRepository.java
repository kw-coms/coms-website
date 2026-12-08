package com.coms.backend.repository;

import com.coms.backend.domain.WebPushVapidKey;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDateTime;

public interface WebPushVapidKeyRepository extends JpaRepository<WebPushVapidKey, Long> {

    /**
     * Insert-only. {@code save} on an entity with a preassigned id merges, which silently replaces a
     * key another instance already committed; this leaves the winner's row untouched (returns 0).
     * Two inserts racing past the NOT EXISTS check collide on the primary key instead, and the
     * loser's unique violation is also a no-op for the stored key (the caller treats it as 0).
     */
    @Transactional
    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query(value = "INSERT INTO web_push_vapid_keys (id, public_key, private_key, created_at) "
            + "SELECT CAST(:id AS BIGINT), CAST(:publicKey AS VARCHAR(128)), CAST(:privateKey AS VARCHAR(128)), "
            + "CAST(:createdAt AS TIMESTAMP) WHERE NOT EXISTS (SELECT 1 FROM web_push_vapid_keys WHERE id = :id)",
            nativeQuery = true)
    int insertIfAbsent(@Param("id") long id, @Param("publicKey") String publicKey,
                       @Param("privateKey") String privateKey, @Param("createdAt") LocalDateTime createdAt);
}
