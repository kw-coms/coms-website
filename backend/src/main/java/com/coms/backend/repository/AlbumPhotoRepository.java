package com.coms.backend.repository;

import com.coms.backend.domain.AlbumPhoto;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;

import java.util.Collection;
import java.util.List;

public interface AlbumPhotoRepository extends JpaRepository<AlbumPhoto, Long> {
    List<AlbumPhoto> findByAlbumIdOrderByCreatedAtDescIdDesc(Long albumId);

    List<AlbumPhoto> findByAlbumIdIn(Collection<Long> albumIds);

    List<AlbumPhoto> findByUploaderMemberId(Long uploaderMemberId);

    /** One row per album: [albumId, photo count, newest photo id]. Newest = highest id, ids only grow. */
    @Query("select p.albumId, count(p), max(p.id) from AlbumPhoto p where p.albumId in :ids group by p.albumId")
    List<Object[]> stats(@org.springframework.data.repository.query.Param("ids") Collection<Long> ids);

    List<AlbumPhoto> findByAlbumIdOrderByIdDesc(Long albumId, Pageable page);

    List<AlbumPhoto> findByAlbumIdAndIdLessThanOrderByIdDesc(Long albumId, Long before, Pageable page);

    @Query("select p.storedName from AlbumPhoto p")
    List<String> allStoredNames();

    @Query("select p.thumbName from AlbumPhoto p")
    List<String> allThumbNames();

    @Query("select coalesce(sum(p.sizeBytes), 0) from AlbumPhoto p where p.albumId = :albumId")
    long totalBytes(Long albumId);
}
