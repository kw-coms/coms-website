package com.coms.backend.repository;

import com.coms.backend.domain.NotificationEmail;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDateTime;
import java.util.Collection;
import java.util.List;

public interface NotificationEmailRepository extends JpaRepository<NotificationEmail, Long> {

    List<NotificationEmail> findTop50ByStatusAndNextAttemptAtLessThanEqualOrderByIdAsc(
            NotificationEmail.Status status, LocalDateTime now);

    List<NotificationEmail> findByRecipientStudentIdAndStatusAndCategoryInAndNextAttemptAtLessThanEqualOrderByIdAsc(
            String recipientStudentId, NotificationEmail.Status status,
            Collection<NotificationEmail.Category> categories, LocalDateTime now);

    long countByStatusAndSentAtGreaterThanEqual(NotificationEmail.Status status, LocalDateTime since);

    boolean existsByDedupeKey(String dedupeKey);

    long countByStatus(NotificationEmail.Status status);

    long countByStatusAndCreatedAtGreaterThanEqual(NotificationEmail.Status status, LocalDateTime since);

    @Transactional
    @Modifying
    @Query("delete from NotificationEmail e where e.createdAt < :cutoff")
    int deleteCreatedBefore(@Param("cutoff") LocalDateTime cutoff);

    /**
     * Writes a row's delivery state by id. Unlike {@code save} (a merge), a row deleted meanwhile,
     * say because its member withdrew, stays deleted: the update just touches nothing.
     */
    @Transactional
    @Modifying
    @Query("update NotificationEmail e set e.status = :status, e.attempts = :attempts,"
            + " e.nextAttemptAt = :nextAttemptAt, e.sentAt = :sentAt where e.id = :id"
            + " and e.status = com.coms.backend.domain.NotificationEmail.Status.SENDING")
    int updateDelivery(@Param("id") Long id, @Param("status") NotificationEmail.Status status,
                       @Param("attempts") int attempts, @Param("nextAttemptAt") LocalDateTime nextAttemptAt,
                       @Param("sentAt") LocalDateTime sentAt);

    /**
     * Takes a PENDING row for sending: exactly one caller gets 1, so two backend instances never
     * send the same row. {@code leaseUntil} is when the claim lapses (see {@link #releaseExpiredClaims}).
     */
    @Transactional
    @Modifying
    @Query("update NotificationEmail e set e.status = com.coms.backend.domain.NotificationEmail.Status.SENDING,"
            + " e.nextAttemptAt = :leaseUntil where e.id = :id"
            + " and e.status = com.coms.backend.domain.NotificationEmail.Status.PENDING")
    int claim(@Param("id") Long id, @Param("leaseUntil") LocalDateTime leaseUntil);

    /** A claim whose sender died: back to PENDING (at-least-once, as before). */
    @Transactional
    @Modifying
    @Query("update NotificationEmail e set e.status = com.coms.backend.domain.NotificationEmail.Status.PENDING"
            + " where e.status = com.coms.backend.domain.NotificationEmail.Status.SENDING and e.nextAttemptAt <= :now")
    int releaseExpiredClaims(@Param("now") LocalDateTime now);

    /** Joins the caller's transaction, so the cancel commits with the deletion that caused it. */
    @Transactional
    @Modifying
    @Query("update NotificationEmail e set e.status = com.coms.backend.domain.NotificationEmail.Status.SKIPPED"
            + " where e.linkPath = :linkPath and e.status in (com.coms.backend.domain.NotificationEmail.Status.PENDING,"
            + " com.coms.backend.domain.NotificationEmail.Status.SENDING)")
    int skipPendingByLinkPath(@Param("linkPath") String linkPath);

    @Modifying
    @Query("delete from NotificationEmail e where e.recipientStudentId = :studentId")
    void deleteByRecipientStudentId(@Param("studentId") String studentId);
}
