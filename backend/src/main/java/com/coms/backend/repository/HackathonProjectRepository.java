package com.coms.backend.repository;

import com.coms.backend.domain.HackathonProject;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import java.util.Collection;
import java.util.List;
import java.util.Optional;

public interface HackathonProjectRepository extends JpaRepository<HackathonProject, String> {
    List<HackathonProject> findByEventIdOrderByPositionAscIdAsc(Long eventId);
    Optional<HackathonProject> findByEventIdAndId(Long eventId, String id);
    long countByEventId(Long eventId);
    long countByEventIdAndPublishedTrue(Long eventId);
    @Query("select p.eventId as eventId, count(p) as count from HackathonProject p where p.published = true and p.eventId in :eventIds group by p.eventId")
    List<PublishedCount> countPublishedByEventIds(@Param("eventIds") Collection<Long> eventIds);

    interface PublishedCount {
        Long getEventId();
        long getCount();
    }
    boolean existsByEventIdAndIdAndPublishedTrue(Long eventId, String id);
    List<HackathonProject> findByEventIdAndPublishedTrueOrderByPositionAscIdAsc(Long eventId);

    @Query("select p from HackathonProject p where p.eventId = :eventId and :memberId member of p.memberIds order by p.position, p.id")
    List<HackathonProject> findForMember(Long eventId, Long memberId);
    @Query("select max(project.position) from HackathonProject project where project.eventId = :eventId")
    Optional<Integer> maxPositionByEventId(Long eventId);
}
