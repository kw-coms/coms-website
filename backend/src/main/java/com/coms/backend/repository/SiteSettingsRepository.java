package com.coms.backend.repository;

import com.coms.backend.domain.SiteSettings;
import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;

import java.util.Optional;

public interface SiteSettingsRepository extends JpaRepository<SiteSettings, Long> {
    /** Serialises two saves of the channel list, so the revision check of the second sees the first. */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select s from SiteSettings s where s.id = 1")
    Optional<SiteSettings> findForUpdate();
}
