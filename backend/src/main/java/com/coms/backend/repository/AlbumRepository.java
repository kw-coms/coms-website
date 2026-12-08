package com.coms.backend.repository;

import com.coms.backend.domain.Album;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;

public interface AlbumRepository extends JpaRepository<Album, Long> {
    List<Album> findAllByOrderByCreatedAtDescIdDesc();

    List<Album> findByPublicAlbumTrueOrderByCreatedAtDescIdDesc();

    Optional<Album> findByActivityId(Long activityId);
}
