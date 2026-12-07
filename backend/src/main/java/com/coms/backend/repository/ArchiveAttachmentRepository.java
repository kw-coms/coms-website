package com.coms.backend.repository;

import com.coms.backend.domain.ArchiveAttachment;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.Collection;
import java.util.List;
import java.util.Optional;

public interface ArchiveAttachmentRepository extends JpaRepository<ArchiveAttachment, Long> {
    List<ArchiveAttachment> findByArchiveFileIdOrderByPositionAsc(Long archiveFileId);
    List<ArchiveAttachment> findByArchiveFileIdInOrderByPositionAsc(Collection<Long> archiveFileIds);
    Optional<ArchiveAttachment> findByIdAndArchiveFileId(Long id, Long archiveFileId);

    @Query("""
            select coalesce(sum(a.fileSize), 0) from ArchiveAttachment a
            where a.archiveFileId in (select f.id from ArchiveFile f where f.uploadedBy = :studentId)
            """)
    long sumFileSizeByUploader(@Param("studentId") String studentId);
}
