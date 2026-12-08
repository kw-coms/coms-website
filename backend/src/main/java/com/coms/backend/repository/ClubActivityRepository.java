package com.coms.backend.repository;

import com.coms.backend.domain.ClubActivity;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.List;

public interface ClubActivityRepository extends JpaRepository<ClubActivity, Long> {
    @Query("SELECT a FROM ClubActivity a ORDER BY CASE WHEN a.eventDate IS NULL THEN 1 ELSE 0 END, a.eventDate DESC, a.createdAt DESC")
    List<ClubActivity> findAllByOrderByEventDateDescCreatedAtDesc();
    List<ClubActivity> findByShowOnTimelineTrue();

    /** One-off schedules whose [eventDate, endDate] overlaps [from, to]. */
    @org.springframework.data.jpa.repository.Query("select a from ClubActivity a where a.kind = com.coms.backend.domain.ClubActivity.Kind.SCHEDULE"
            + " and a.eventDate is not null and a.eventDate <= :to and coalesce(a.endDate, a.eventDate) >= :from"
            + " order by a.eventDate, a.id")
    List<ClubActivity> findScheduleOverlapping(@org.springframework.data.repository.query.Param("from") java.time.LocalDate from,
                                               @org.springframework.data.repository.query.Param("to") java.time.LocalDate to);

    long countByCategory(String category);

    /** Atomic view counter; see NoticeRepository#incrementViewCount for why not load-and-save. */
    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query("update ClubActivity a set a.viewCount = a.viewCount + 1 where a.id = :id")
    int incrementViewCount(@Param("id") Long id);

    @Query("SELECT a.category AS category, COUNT(a) AS total FROM ClubActivity a GROUP BY a.category")
    List<Object[]> countByCategory();
}
