package com.coms.backend.repository;

import com.coms.backend.domain.ArchiveFile;
import jakarta.persistence.LockModeType;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.List;
import java.util.Optional;

public interface ArchiveFileRepository extends JpaRepository<ArchiveFile, Long> {
    List<ArchiveFile> findAllByOrderByUploadedAtDesc();

    List<ArchiveFile> findAllByOrderByUploadedAtDesc(Pageable pageable);

    @Query("""
            select a from ArchiveFile a where (
              a.studyGroupId is null and (
              :admin = true or a.visibility = com.coms.backend.domain.ArchiveFile.Visibility.PUBLIC or
              (:studentId is not null and (
                a.uploadedBy = :studentId or
                a.visibility = com.coms.backend.domain.ArchiveFile.Visibility.MEMBERS or
                (:officer = true and a.visibility = com.coms.backend.domain.ArchiveFile.Visibility.OFFICERS) or
                (a.visibility = com.coms.backend.domain.ArchiveFile.Visibility.SELECTED and
                  :studentId member of a.selectedStudentIds))))
              or (a.studyGroupId is not null and a.visibility = com.coms.backend.domain.ArchiveFile.Visibility.GROUP
                and :studentId is not null
                and exists (select account.id from Member account where account.studentId = :studentId
                  and account.role <> com.coms.backend.domain.Member.Role.ASSOCIATE)
                and (:activityWriter = true or
                  exists (select g.id from StudyGroup g where g.id = a.studyGroupId and g.leaderStudentId = :studentId) or
                  exists (select m.id from StudyGroupMember m where m.groupId = a.studyGroupId
                    and m.studentId = :studentId and m.status = com.coms.backend.domain.StudyGroupMember.Status.APPROVED) or
                  (a.studySessionId is not null and exists (select o.id from StudyGroup o where o.id = a.studyGroupId
                    and o.kind = com.coms.backend.domain.StudyGroup.Kind.STUDY and o.materialsOpen = true and o.hidden = false
                    and o.status <> com.coms.backend.domain.StudyGroup.Status.PROPOSED)))))
              and (:studyGroupId is null or a.studyGroupId = :studyGroupId)
              and (:studySessionId is null or a.studySessionId = :studySessionId)
            order by a.uploadedAt desc
            """)
    List<ArchiveFile> findVisible(@Param("studentId") String studentId, @Param("officer") boolean officer,
                                  @Param("admin") boolean admin, @Param("activityWriter") boolean activityWriter,
                                  @Param("studyGroupId") Long studyGroupId, @Param("studySessionId") Long studySessionId,
                                  Pageable pageable);

    /** Files per round; the key is the round's id. */
    @Query("select a.studySessionId as groupId, count(a) as count from ArchiveFile a where a.studySessionId in :sessionIds group by a.studySessionId")
    List<StudyInterestRepository.GroupCount> countByRounds(@Param("sessionIds") java.util.Collection<Long> sessionIds);

    /** A deleted round leaves its materials in the group. */
    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query("update ArchiveFile a set a.studySessionId = null where a.studySessionId = :sessionId")
    void detachStudySession(@Param("sessionId") Long sessionId);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select a from ArchiveFile a where a.id = :id")
    Optional<ArchiveFile> findByIdForUpdate(@Param("id") Long id);

    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query("UPDATE ArchiveFile a SET a.viewCount = a.viewCount + 1 WHERE a.id = :id")
    int incrementViewCount(@Param("id") Long id);
}
