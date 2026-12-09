package com.coms.backend.repository;

import com.coms.backend.domain.HackathonReview;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.List;
import java.util.Optional;

public interface HackathonReviewRepository extends JpaRepository<HackathonReview, Long> {
    boolean existsByProjectIdAndGenerationAndNameKey(String projectId, Integer generation, String nameKey);
    Optional<HackathonReview> findByProjectIdAndGenerationAndNameKey(String projectId, Integer generation, String nameKey);
    List<HackathonReview> findAllByOrderByCreatedAtAscIdAsc();
    boolean existsByEventIdAndProjectIdAndGenerationAndNameKeyAndReviewerStudentIdIsNull(Long eventId, String projectId, Integer generation, String nameKey);
    boolean existsByEventIdAndProjectIdAndIpKey(Long eventId, String projectId, String ipKey);
    boolean existsByEventIdAndProjectIdAndReviewerStudentId(Long eventId, String projectId, String reviewerStudentId);
    Optional<HackathonReview> findByEventIdAndProjectIdAndGenerationAndNameKey(Long eventId, String projectId, Integer generation, String nameKey);
    List<HackathonReview> findByEventIdOrderByCreatedAtAscIdAsc(Long eventId);
    boolean existsByEventId(Long eventId);

    /**
     * Withdrawal: the scores stay in the event result, the member's identity does not. The row becomes
     * an anonymous one; name_key stays unique per row so it cannot collide on the guest-review index.
     */
    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query("update HackathonReview r set r.reviewerStudentId = null, r.ipKey = null, r.name = '탈퇴한 회원', "
            + "r.nameKey = concat('withdrawn-', cast(r.id as string)) where r.reviewerStudentId = :studentId")
    int anonymizeReviewer(@Param("studentId") String studentId);
    boolean existsByEventIdAndProjectId(Long eventId, String projectId);
}
