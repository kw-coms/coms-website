package com.coms.backend.repository;

import com.coms.backend.domain.StudySession;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Optional;

public interface StudySessionRepository extends JpaRepository<StudySession, Long> {
    List<StudySession> findByGroupIdOrderByRoundNoAsc(Long groupId);
    List<StudySession> findByGroupIdIn(java.util.Collection<Long> groupIds);
    List<StudySession> findByGroupIdInAndDateBetweenOrderByDateAscRoundNoAsc(java.util.Collection<Long> groupIds,
            java.time.LocalDate from, java.time.LocalDate to);
    Optional<StudySession> findByIdAndGroupId(Long id, Long groupId);
    Optional<StudySession> findTopByGroupIdOrderByRoundNoDesc(Long groupId);

    List<StudySession> findByGroupIdInAndDateGreaterThanEqual(java.util.Collection<Long> groupIds, java.time.LocalDate from);

    /** Per group: rounds with homework this member has not marked done. */
    @Query("""
            select s.groupId as groupId, count(s) as count from StudySession s
            where s.groupId in :groupIds and s.homework is not null
              and not exists (select h.id from StudyHomeworkSubmission h where h.sessionId = s.id and h.studentId = :studentId)
            group by s.groupId
            """)
    List<StudyInterestRepository.GroupCount> countOpenHomework(@Param("groupIds") java.util.Collection<Long> groupIds, @Param("studentId") String studentId);

    @Query("select s.groupId as groupId, count(s) as count from StudySession s where s.groupId in :groupIds and s.date <= :today group by s.groupId")
    List<StudyInterestRepository.GroupCount> countDone(@Param("groupIds") java.util.Collection<Long> groupIds, @Param("today") java.time.LocalDate today);

    interface OwnAttendance {
        Long getGroupId();
        long getEligible();
        long getAttended();
    }

    /** One member's own attendance per group, by the rule of StudyAttendanceService.rates; it can read nobody else's. */
    @Query("""
            select s.groupId as groupId, count(c) as eligible, count(r) as attended
            from StudySession s join AttendanceSession c on c.studySessionId = s.id
              join StudyGroupMember m on m.groupId = s.groupId and m.studentId = :studentId
                and m.status = com.coms.backend.domain.StudyGroupMember.Status.APPROVED
              left join AttendanceRecord r on r.sessionId = c.id and r.studentId = m.studentId
                and r.status <> com.coms.backend.domain.AttendanceRecord.Status.ABSENT
            where s.groupId in :groupIds and s.date <= :today and c.firstOpenedAt <= :now and c.firstOpenedAt >= m.joinedAt
            group by s.groupId
            """)
    List<OwnAttendance> countOwnAttendance(@Param("groupIds") java.util.Collection<Long> groupIds, @Param("studentId") String studentId,
                                           @Param("today") java.time.LocalDate today, @Param("now") LocalDateTime now);

    List<StudySession> findByGroupIdAndDateLessThanEqualOrderByDateDescRoundNoDesc(Long groupId, java.time.LocalDate today);

    @Query("""
            select s.id from StudySession s, StudyGroup g where g.id = s.groupId and g.hidden = false
              and g.kind = com.coms.backend.domain.StudyGroup.Kind.STUDY
              and g.status in (com.coms.backend.domain.StudyGroup.Status.RECRUITING, com.coms.backend.domain.StudyGroup.Status.ACTIVE)
              and s.homework is not null and s.homeworkRemindedAt is null and s.homeworkDueAt > :now and s.homeworkDueAt < :until
            order by s.id
            """)
    List<Long> findHomeworkToRemind(@Param("now") LocalDateTime now, @Param("until") LocalDateTime until);

    /** Takes the one reminder of a round's current deadline; returns 1 for the one caller that got it. Leaves @Version alone, so an open edit form stays valid. */
    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query("""
            update StudySession s set s.homeworkRemindedAt = :now where s.id = :id
              and s.homework is not null and s.homeworkRemindedAt is null and s.homeworkDueAt > :now and s.homeworkDueAt < :until
            """)
    int claimHomeworkReminder(@Param("id") Long id, @Param("now") LocalDateTime now, @Param("until") LocalDateTime until);

    @Query("select s.groupId from StudySession s where s.id = :id")
    Optional<Long> findGroupIdById(@Param("id") Long id);
}
