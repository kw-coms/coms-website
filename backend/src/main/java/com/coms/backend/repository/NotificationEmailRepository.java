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

    long countByStatus(NotificationEmail.Status status);

    long countByStatusAndCreatedAtGreaterThanEqual(NotificationEmail.Status status, LocalDateTime since);

    @Transactional
    @Modifying
    @Query("delete from NotificationEmail e where e.createdAt < :cutoff")
    int deleteCreatedBefore(@Param("cutoff") LocalDateTime cutoff);

    @Modifying
    @Query("delete from NotificationEmail e where e.recipientStudentId = :studentId")
    void deleteByRecipientStudentId(@Param("studentId") String studentId);
}
