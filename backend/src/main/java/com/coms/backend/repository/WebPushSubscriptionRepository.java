package com.coms.backend.repository;

import com.coms.backend.domain.WebPushSubscription;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Optional;

public interface WebPushSubscriptionRepository extends JpaRepository<WebPushSubscription, Long> {
    Optional<WebPushSubscription> findByEndpoint(String endpoint);

    List<WebPushSubscription> findByMemberIdOrderByCreatedAtAsc(Long memberId);

    /** 학번 of every member with at least one device: fan-outs queue web push work only for these. */
    @Query("SELECT m.studentId FROM Member m WHERE m.id IN (SELECT s.memberId FROM WebPushSubscription s)")
    List<String> findSubscribedStudentIds();

    long countByMemberId(Long memberId);

    void deleteByMemberId(Long memberId);

    // The write paths below are single conditional statements: a send that took a long time cannot
    // write back an old owner or delete a row that has since been handed to someone else.

    @Transactional
    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query("DELETE FROM WebPushSubscription s WHERE s.endpoint = :endpoint AND s.memberId = :memberId")
    int deleteByEndpointAndMemberId(@Param("endpoint") String endpoint, @Param("memberId") Long memberId);

    @Transactional
    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query("DELETE FROM WebPushSubscription s WHERE s.id = :id AND s.memberId = :memberId")
    int deleteByIdAndMemberId(@Param("id") Long id, @Param("memberId") Long memberId);

    @Transactional
    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query("UPDATE WebPushSubscription s SET s.failureCount = 0, s.lastSuccessAt = :now "
            + "WHERE s.id = :id AND s.memberId = :memberId")
    int markSuccess(@Param("id") Long id, @Param("memberId") Long memberId, @Param("now") LocalDateTime now);

    @Transactional
    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query("UPDATE WebPushSubscription s SET s.failureCount = s.failureCount + 1 "
            + "WHERE s.id = :id AND s.memberId = :memberId")
    int markRejected(@Param("id") Long id, @Param("memberId") Long memberId);

    @Transactional
    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query("DELETE FROM WebPushSubscription s WHERE s.id = :id AND s.memberId = :memberId AND s.failureCount >= :limit")
    int deleteIfRejectedTooOften(@Param("id") Long id, @Param("memberId") Long memberId, @Param("limit") int limit);

    /** A device nothing has reached for a long time is dead even if the provider never said 410. */
    @Transactional
    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query("DELETE FROM WebPushSubscription s WHERE s.id = :id AND s.memberId = :memberId "
            + "AND COALESCE(s.lastSuccessAt, s.createdAt) < :cutoff")
    int deleteIfSilentSince(@Param("id") Long id, @Param("memberId") Long memberId, @Param("cutoff") LocalDateTime cutoff);

    @Transactional
    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query("DELETE FROM WebPushSubscription s WHERE s.sessionFamily = :family")
    int deleteBySessionFamily(@Param("family") String family);

    @Transactional
    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query("DELETE FROM WebPushSubscription s WHERE s.memberId IN (SELECT m.id FROM Member m WHERE m.studentId = :studentId)")
    int deleteByStudentId(@Param("studentId") String studentId);

    /** Retention: subscriptions whose login session expired or was revoked without going through logout. */
    @Transactional
    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query("DELETE FROM WebPushSubscription s WHERE s.sessionFamily IS NOT NULL AND NOT EXISTS ("
            + "SELECT 1 FROM RefreshSession r WHERE r.family = s.sessionFamily AND r.revokedAt IS NULL AND r.expiresAt > :now)")
    int deleteWithoutLiveSession(@Param("now") LocalDateTime now);
}
