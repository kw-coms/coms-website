package com.coms.backend.repository;

import com.coms.backend.domain.StudyGroup;
import jakarta.persistence.LockModeType;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.*;
import org.springframework.data.repository.query.Param;
import java.util.*;

public interface StudyGroupRepository extends JpaRepository<StudyGroup, Long> {
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select g from StudyGroup g where g.id = :id")
    Optional<StudyGroup> findByIdForUpdate(@Param("id") Long id);
    List<StudyGroup> findAllByOrderByCreatedAtDescIdDesc();
    /** The list page: filtered in SQL, ended groups last then newest first, never more than the page asks for. */
    @Query("""
            select g from StudyGroup g where g.kind = :kind and g.status in :statuses
              and (:officer = true or g.hidden = false or g.id in :joined)
            order by case when g.status = com.coms.backend.domain.StudyGroup.Status.ENDED then 1 else 0 end, g.createdAt desc, g.id desc
            """)
    List<StudyGroup> findListed(@Param("kind") StudyGroup.Kind kind, @Param("statuses") Collection<StudyGroup.Status> statuses,
                                @Param("officer") boolean officer, @Param("joined") Collection<Long> joined, Pageable page);
    long countByCreatedByAndCreatedAtAfter(String createdBy, java.time.LocalDateTime since);
    long countByCreatedByAndStatusNot(String createdBy, StudyGroup.Status status);
    List<StudyGroup> findTop20ByStatusAndHiddenFalseOrderByCreatedAtDescIdDesc(StudyGroup.Status status);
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
