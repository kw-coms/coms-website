package com.coms.backend.repository;

import com.coms.backend.domain.ExternalContest;
import org.springframework.data.jpa.repository.JpaRepository;

import java.time.Instant;
import java.util.List;

public interface ExternalContestRepository extends JpaRepository<ExternalContest, Long> {
    List<ExternalContest> findBySource(String source);

    List<ExternalContest> findByEndAtAfterAndStartAtBeforeOrderByStartAtAsc(Instant endAfter, Instant startBefore);

    List<ExternalContest> findByEndAtAfterOrderByStartAtAsc(Instant endAfter);

    long deleteByEndAtBefore(Instant cutoff);
}
