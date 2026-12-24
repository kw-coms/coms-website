package com.coms.backend.repository;

import com.coms.backend.domain.StudyGroupMember;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import java.util.*;

public interface StudyGroupMemberRepository extends JpaRepository<StudyGroupMember, Long> {
    Optional<StudyGroupMember> findByGroupIdAndStudentId(Long groupId, String studentId);
    List<StudyGroupMember> findByGroupIdOrderByJoinedAtAscIdAsc(Long groupId);
    List<StudyGroupMember> findByGroupIdAndStatus(Long groupId, StudyGroupMember.Status status);
    List<StudyGroupMember> findByStudentIdAndStatus(String studentId, StudyGroupMember.Status status);
    List<StudyGroupMember> findByStudentId(String studentId);
    @Query("select m.groupId as groupId, count(m) as count from StudyGroupMember m where m.groupId in :groupIds and m.status = :status group by m.groupId")
    List<StudyInterestRepository.GroupCount> countByGroupIds(@Param("groupIds") Collection<Long> groupIds, @Param("status") StudyGroupMember.Status status);
    long countByGroupIdAndStatus(Long groupId, StudyGroupMember.Status status);
    void deleteByGroupIdAndStudentId(Long groupId, String studentId);
    void deleteByStudentId(String studentId);
}
