package com.coms.backend.repository;

import com.coms.backend.domain.MeetingPollAvailability;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.Collection;
import java.util.List;
import java.util.Optional;

public interface MeetingPollAvailabilityRepository extends JpaRepository<MeetingPollAvailability, Long> {
    List<MeetingPollAvailability> findByPollIdOrderByUpdatedAtAscIdAsc(Long pollId);

    List<MeetingPollAvailability> findByPollIdInOrderByUpdatedAtAscIdAsc(Collection<Long> pollIds);

    List<MeetingPollAvailability> findByPollIdIn(Collection<Long> pollIds);

    Optional<MeetingPollAvailability> findByPollIdAndStudentId(Long pollId, String studentId);

    void deleteByPollId(Long pollId);

    void deleteByPollIdAndStudentId(Long pollId, String studentId);

    void deleteByStudentId(String studentId);

    @org.springframework.data.jpa.repository.Modifying(clearAutomatically = true, flushAutomatically = true)
    @org.springframework.data.jpa.repository.Query("delete from MeetingPollAvailability a where a.studentId = :studentId and a.pollId in (select p.id from MeetingPoll p where p.studyGroupId = :groupId)")
    void deleteByStudentIdInGroup(@org.springframework.data.repository.query.Param("groupId") Long groupId, @org.springframework.data.repository.query.Param("studentId") String studentId);
}
