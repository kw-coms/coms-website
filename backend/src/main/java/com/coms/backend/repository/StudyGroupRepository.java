package com.coms.backend.repository;

import com.coms.backend.domain.StudyGroup;
import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.*;
import org.springframework.data.repository.query.Param;
import java.util.*;

public interface StudyGroupRepository extends JpaRepository<StudyGroup, Long> {
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select g from StudyGroup g where g.id = :id")
    Optional<StudyGroup> findByIdForUpdate(@Param("id") Long id);
    List<StudyGroup> findAllByOrderByCreatedAtDescIdDesc();
    List<StudyGroup> findByLeaderStudentIdAndStatusNotOrderByNameAsc(String leaderStudentId, StudyGroup.Status status);
    List<StudyGroup> findByStatusOrderByCreatedAtDescIdDesc(StudyGroup.Status status);
    /** Call only while holding {@link #findByIdForUpdate}; native so the entity's @Version stays untouched. */
    @Modifying
    @Query(value = "update study_groups set room_seq = room_seq + 1 where id = :id", nativeQuery = true)
    int bumpRoomSeq(@Param("id") Long id);
    @Query(value = "select room_seq from study_groups where id = :id", nativeQuery = true)
    long roomSeq(@Param("id") Long id);
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select g from StudyGroup g where g.leaderStudentId = :studentId or g.createdBy = :studentId order by g.id")
    List<StudyGroup> findAccountGroupsForUpdate(@Param("studentId") String studentId);
}
