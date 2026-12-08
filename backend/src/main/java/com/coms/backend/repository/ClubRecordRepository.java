package com.coms.backend.repository;

import com.coms.backend.domain.ClubRecord;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.Collection;
import java.util.List;

public interface ClubRecordRepository extends JpaRepository<ClubRecord, Long> {
    List<ClubRecord> findByStatusOrderByAwardedOnDescIdDesc(ClubRecord.Status status);

    List<ClubRecord> findAllByOrderByAwardedOnDescIdDesc();

    List<ClubRecord> findBySubmittedByMemberIdOrderByCreatedAtDescIdDesc(Long memberId);

    List<ClubRecord> findBySubmittedByMemberIdAndStatusNot(Long memberId, ClubRecord.Status status);

    @Query("select r from ClubRecord r where r.status = com.coms.backend.domain.ClubRecord.Status.APPROVED and r.id in :ids order by r.awardedOn desc, r.id desc")
    List<ClubRecord> findApprovedByIds(@Param("ids") Collection<Long> ids);

    @Modifying
    @Query("update ClubRecord r set r.submittedByMemberId = null where r.submittedByMemberId = :memberId")
    int clearSubmitter(@Param("memberId") Long memberId);
}
