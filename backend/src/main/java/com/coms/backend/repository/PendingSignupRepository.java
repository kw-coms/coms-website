package com.coms.backend.repository;

import com.coms.backend.domain.PendingSignup;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import jakarta.persistence.LockModeType;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface PendingSignupRepository extends JpaRepository<PendingSignup, UUID> {
    Optional<PendingSignup> findByStudentId(String studentId);

    /** The signup at the email-code step for this 학번 (at most one); verified ones waiting for the 회장 are not. */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("""
            select pendingSignup from PendingSignup pendingSignup
            where pendingSignup.studentId = :studentId and pendingSignup.approvalRequestedAt is null
            """)
    Optional<PendingSignup> findByStudentIdForUpdate(@Param("studentId") String studentId);

    @Query("""
            select count(pendingSignup) from PendingSignup pendingSignup
            where pendingSignup.eligibleMember.id = :eligibleMemberId
              and pendingSignup.approvalRequestedAt is not null and pendingSignup.expiresAt >= :now
            """)
    long countWaitingFor(@Param("eligibleMemberId") long eligibleMemberId, @Param("now") LocalDateTime now);

    @Query("select pendingSignup from PendingSignup pendingSignup where pendingSignup.eligibleMember.id = :eligibleMemberId")
    List<PendingSignup> findAllForRosterRow(@Param("eligibleMemberId") long eligibleMemberId);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select pendingSignup from PendingSignup pendingSignup where pendingSignup.id = :id")
    Optional<PendingSignup> findByIdForUpdate(@Param("id") UUID id);

    @Query("""
            select pendingSignup from PendingSignup pendingSignup join fetch pendingSignup.eligibleMember
            where pendingSignup.expiresAt >= :now
            order by pendingSignup.studentId, pendingSignup.createdAt
            """)
    List<PendingSignup> findLive(@Param("now") LocalDateTime now);

    /** Login identifier is a 학번 (a graduate's is G{year}-{id}, upper-case G) or an email. */
    @Query("""
            select pendingSignup.passwordHash from PendingSignup pendingSignup
            where pendingSignup.approvalRequestedAt is not null and pendingSignup.expiresAt >= :now
              and (pendingSignup.studentId = :identifier or lower(pendingSignup.email) = lower(:identifier))
            """)
    List<String> findAwaitingApprovalPasswordHashes(@Param("identifier") String identifier,
                                                    @Param("now") LocalDateTime now);
}
