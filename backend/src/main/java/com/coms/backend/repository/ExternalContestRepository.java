package com.coms.backend.repository;

import com.coms.backend.domain.ExternalContest;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.util.List;

public interface ExternalContestRepository extends JpaRepository<ExternalContest, Long> {
    List<ExternalContest> findBySource(String source);

    List<ExternalContest> findByEndAtAfterAndStartAtBeforeOrderByStartAtAsc(Instant endAfter, Instant startBefore);

    List<ExternalContest> findByEndAtAfterOrderByStartAtAsc(Instant endAfter);

    // 파생 delete 쿼리는 트랜잭션이 있어야 돈다. 스케줄러는 트랜잭션 밖에서 부르므로 여기서 연다.
    @Transactional
    long deleteByEndAtBefore(Instant cutoff);
}
