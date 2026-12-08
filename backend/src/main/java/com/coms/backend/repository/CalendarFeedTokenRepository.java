package com.coms.backend.repository;

import com.coms.backend.domain.CalendarFeedToken;
import org.springframework.data.jpa.repository.JpaRepository;
import java.util.Optional;

public interface CalendarFeedTokenRepository extends JpaRepository<CalendarFeedToken, String> {
    Optional<CalendarFeedToken> findByTokenHash(String tokenHash);
}
