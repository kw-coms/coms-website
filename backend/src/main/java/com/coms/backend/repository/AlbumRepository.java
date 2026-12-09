package com.coms.backend.repository;

import com.coms.backend.domain.Album;
import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;

import java.util.List;
import java.util.Optional;

public interface AlbumRepository extends JpaRepository<Album, Long> {
    List<Album> findByStudyGroupIdIsNullOrderByCreatedAtDescIdDesc();

    List<Album> findByPublicAlbumTrueAndStudyGroupIdIsNullOrderByCreatedAtDescIdDesc();

    List<Album> findByStudyGroupIdOrderByCreatedAtDescIdDesc(Long studyGroupId);

    /** Row lock for the length of the caller's transaction: serialises the capacity check with the insert. */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select a from Album a where a.id = :id")
    Optional<Album> findWithLockById(@org.springframework.data.repository.query.Param("id") Long id);

    Optional<Album> findByActivityId(Long activityId);
}
