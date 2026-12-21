package com.coms.backend.repository;

import com.coms.backend.domain.StudyInterest;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import java.util.*;

public interface StudyInterestRepository extends JpaRepository<StudyInterest, Long> {
    Optional<StudyInterest> findByGroupIdAndStudentId(Long groupId, String studentId);
    List<StudyInterest> findByGroupId(Long groupId);
    long countByGroupId(Long groupId);

    @Query("select i.groupId as groupId, count(i) as count from StudyInterest i where i.groupId in :groupIds group by i.groupId")
    List<GroupCount> countByGroupIds(@Param("groupIds") Collection<Long> groupIds);

    interface GroupCount {
        Long getGroupId();
        long getCount();
    }
    void deleteByGroupIdAndStudentId(Long groupId, String studentId);
    void deleteByStudentId(String studentId);
}
