package com.coms.backend.repository;

import com.coms.backend.domain.ExternalContest;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.util.List;

public interface ExternalContestRepository extends JpaRepository<ExternalContest, Long> {
    List<ExternalContest> findBySource(String source);

    List<ExternalContest> findByCategoryNotAndEndAtAfterAndStartAtBeforeOrderByStartAtAsc(String category, Instant endAfter, Instant startBefore);

    List<ExternalContest> findByCategoryNotAndEndAtAfterOrderByStartAtAsc(String category, Instant endAfter);

    List<ExternalContest> findByCategoryAndEndAtAfterAndStartAtBefore(String category, Instant endAfter, Instant startBefore);

    List<ExternalContest> findByCategoryAndEndAtAfterOrderByStartAtAsc(String category, Instant endAfter);

    // 파생 delete 쿼리는 트랜잭션이 있어야 돈다. 스케줄러는 트랜잭션 밖에서 부르므로 여기서 연다.
    @Transactional
    long deleteByEndAtBeforeAndSourceNot(Instant cutoff, String source);

    @Transactional
    long deleteBySourceAndEndAtBefore(String source, Instant cutoff);
}
