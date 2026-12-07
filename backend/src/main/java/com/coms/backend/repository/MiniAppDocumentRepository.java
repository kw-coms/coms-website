package com.coms.backend.repository;

import com.coms.backend.domain.MiniAppDocument;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;

public interface MiniAppDocumentRepository extends JpaRepository<MiniAppDocument, Long> {
    Optional<MiniAppDocument> findByAppAndContentTypeAndOwnerStudentIdAndContentId(String app, String contentType, String ownerStudentId, String contentId);

    Optional<MiniAppDocument> findByAppAndShareSlugAndSharedTrue(String app, String shareSlug);

    boolean existsByShareSlug(String shareSlug);

    List<MiniAppDocument> findByAppAndOwnerStudentIdOrderByUpdatedAtDesc(String app, String ownerStudentId);

    /** The public gallery: metadata only, so a page of it never loads every payload. */
    List<SharedSummary> findTop100ByAppAndSharedTrueOrderBySharedAtDesc(String app);

    long countByOwnerStudentId(String ownerStudentId);

    void deleteByOwnerStudentId(String ownerStudentId);

    interface SharedSummary {
        Long getId();
        String getApp();
        String getContentType();
        String getContentId();
        String getTitle();
        String getDescription();
        String getOwnerName();
        String getShareSlug();
        java.time.LocalDateTime getCreatedAt();
        java.time.LocalDateTime getUpdatedAt();
        java.time.LocalDateTime getSharedAt();
    }
}
