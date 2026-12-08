package com.coms.backend.repository;

import com.coms.backend.domain.AlbumPhoto;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;

import java.time.LocalDateTime;
import java.util.Collection;
import java.util.List;

public interface AlbumPhotoRepository extends JpaRepository<AlbumPhoto, Long> {
    List<AlbumPhoto> findByAlbumIdOrderByCreatedAtDescIdDesc(Long albumId);

    List<AlbumPhoto> findByAlbumIdIn(Collection<Long> albumIds);

    List<AlbumPhoto> findByUploaderMemberId(Long uploaderMemberId);

    long countByUploaderMemberIdAndCreatedAtGreaterThanEqual(Long uploaderMemberId, LocalDateTime since);

    @Query("select coalesce(sum(p.sizeBytes), 0) from AlbumPhoto p where p.albumId = :albumId")
    long totalBytes(Long albumId);
}
