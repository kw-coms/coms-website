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
    /**
     * The list page: filtered in SQL, ended groups last then newest first, never more than the page asks for.
     * An ended study with no round held and nobody but its leader (a proposal taken back) is listed only for who was in it,
     * or for an officer when its leader is gone: the officer may still name a new one.
     */
    @Query("""
            select g from StudyGroup g where g.kind = :kind and g.status in :statuses
              and (:officer = true or g.hidden = false or g.id in :joined)
              and (g.status <> com.coms.backend.domain.StudyGroup.Status.ENDED or g.kind <> com.coms.backend.domain.StudyGroup.Kind.STUDY or g.id in :joined
                   or (:officer = true and g.leaderStudentId is null)
                   or exists (select s.id from StudySession s where s.groupId = g.id and s.date <= :today)
                   or (select count(m) from StudyGroupMember m where m.groupId = g.id and m.status = com.coms.backend.domain.StudyGroupMember.Status.APPROVED) > 1)
            order by case when g.status = com.coms.backend.domain.StudyGroup.Status.ENDED then 1 else 0 end, g.createdAt desc, g.id desc
            """)
    List<StudyGroup> findListed(@Param("kind") StudyGroup.Kind kind, @Param("statuses") Collection<StudyGroup.Status> statuses,
                                @Param("officer") boolean officer, @Param("joined") Collection<Long> joined,
                                @Param("today") java.time.LocalDate today, Pageable page);
    long countByCreatedByAndCreatedAtAfter(String createdBy, java.time.LocalDateTime since);
    long countByCreatedByAndStatusNot(String createdBy, StudyGroup.Status status);
    List<StudyGroup> findTop20ByStatusAndHiddenFalseOrderByCreatedAtDescIdDesc(StudyGroup.Status status);
    boolean existsByIdAndKindAndLeaderStudentId(Long id, StudyGroup.Kind kind, String leaderStudentId);
    List<StudyGroup> findByStatusOrderByCreatedAtDescIdDesc(StudyGroup.Status status);
    /** Call only while holding {@link #findByIdForUpdate}; native so the entity's @Version stays untouched. */
    @Modifying
    @Query(value = "update study_groups set room_seq = room_seq + 1 where id = :id", nativeQuery = true)
    int bumpRoomSeq(@Param("id") Long id);
    @Query(value = "select room_seq from study_groups where id = :id", nativeQuery = true)
    long roomSeq(@Param("id") Long id);
    /** The look: native for the same reason as {@link #bumpRoomSeq}, and call only under the same lock. */
    @Modifying
    @Query(value = "update study_groups set color = :color where id = :id", nativeQuery = true)
    int setColor(@Param("id") Long id, @Param("color") String color);
    @Modifying
    @Query(value = "update study_groups set picture_small_name = :small, picture_large_name = :large, picture_updated_at = :at where id = :id", nativeQuery = true)
    int setPicture(@Param("id") Long id, @Param("small") String small, @Param("large") String large, @Param("at") java.time.LocalDateTime at);
    @Query("select g.pictureSmallName from StudyGroup g where g.pictureSmallName is not null")
    List<String> allPictureSmallNames();
    @Query("select g.pictureLargeName from StudyGroup g where g.pictureLargeName is not null")
    List<String> allPictureLargeNames();
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select g from StudyGroup g where g.leaderStudentId = :studentId or g.createdBy = :studentId order by g.id")
    List<StudyGroup> findAccountGroupsForUpdate(@Param("studentId") String studentId);
}
