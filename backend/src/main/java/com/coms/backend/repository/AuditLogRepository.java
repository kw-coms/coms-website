package com.coms.backend.repository;

import com.coms.backend.domain.AuditLog;
import com.coms.backend.dto.LoginFailureCount;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.time.LocalDateTime;
import java.util.Collection;
import java.util.List;

public interface AuditLogRepository extends JpaRepository<AuditLog, Long> {
    List<AuditLog> findAllByOrderByCreatedAtDesc(Pageable pageable);

    Page<AuditLog> findByActionIn(Collection<String> actions, Pageable pageable);

    long countByActionAndCreatedAtAfter(String action, LocalDateTime since);

    /** Failed logins since {@code since} per account; a failure for an unknown 학번 has no actor, so its detail stands in. */
    @Query("""
            SELECT new com.coms.backend.dto.LoginFailureCount(COALESCE(l.actorStudentId, l.detail), COUNT(l))
            FROM AuditLog l WHERE l.action = 'LOGIN_FAILURE' AND l.createdAt > :since AND COALESCE(l.actorStudentId, l.detail) IS NOT NULL
            GROUP BY COALESCE(l.actorStudentId, l.detail)
            ORDER BY COUNT(l) DESC, COALESCE(l.actorStudentId, l.detail)
            """)
    List<LoginFailureCount> topFailureAccountsSince(@Param("since") LocalDateTime since, Pageable pageable);

    @Query("""
            SELECT new com.coms.backend.dto.LoginFailureCount(l.ipAddress, COUNT(l))
            FROM AuditLog l WHERE l.action = 'LOGIN_FAILURE' AND l.createdAt > :since AND l.ipAddress IS NOT NULL
            GROUP BY l.ipAddress
            ORDER BY COUNT(l) DESC, l.ipAddress
            """)
    List<LoginFailureCount> topFailureIpsSince(@Param("since") LocalDateTime since, Pageable pageable);

    List<AuditLog> findByTargetTypeAndTargetIdOrderByCreatedAtDesc(String targetType, String targetId, Pageable pageable);

    /** Account purge: keeps who/what/when of a dues entry, drops the member's identity and payment details. */
    @Modifying(flushAutomatically = true)
    @Query("UPDATE AuditLog l SET l.detail = :redacted WHERE l.targetType = :targetType AND l.detail LIKE :prefix")
    int redactDetailByPrefix(@Param("targetType") String targetType, @Param("prefix") String prefix, @Param("redacted") String redacted);

    /** Retention: the action stays on record, the client address and browser do not. */
    @Modifying
    @Query("""
            UPDATE AuditLog l SET l.ipAddress = NULL, l.userAgent = NULL
            WHERE (l.ipAddress IS NOT NULL OR l.userAgent IS NOT NULL) AND l.createdAt < :before
            """)
    int clearClientDetailsBefore(@Param("before") LocalDateTime before);
}
