package com.coms.backend.repository;

import com.coms.backend.domain.DuesRecord;
import org.springframework.data.jpa.repository.JpaRepository;
import java.util.Collection;
import java.util.List;
import java.util.Optional;

public interface DuesRecordRepository extends JpaRepository<DuesRecord, Long> {
    List<DuesRecord> findByPeriodId(Long periodId);
    List<DuesRecord> findByMemberId(Long memberId);
    List<DuesRecord> findByPeriodIdAndMemberIdIn(Long periodId, Collection<Long> memberIds);
    Optional<DuesRecord> findByPeriodIdAndMemberId(Long periodId, Long memberId);
    List<DuesRecord> findByPeriodIdAndStatus(Long periodId, DuesRecord.Status status);
    void deleteByPeriodId(Long periodId);
    void deleteByMemberId(Long memberId);
    void deleteByPeriodIdAndMemberIdIn(Long periodId, Collection<Long> memberIds);
}
