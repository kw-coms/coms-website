package com.coms.backend.repository;

import com.coms.backend.domain.HackathonReview;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.Collection;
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
    @Query("select distinct r.eventId from HackathonReview r where r.eventId in :eventIds")
    List<Long> eventIdsWithReviews(@Param("eventIds") Collection<Long> eventIds);
    boolean existsByEventIdAndProjectId(Long eventId, String projectId);
}
