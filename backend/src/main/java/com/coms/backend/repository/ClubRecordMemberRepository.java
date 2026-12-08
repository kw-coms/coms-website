package com.coms.backend.repository;

import com.coms.backend.domain.ClubRecordMember;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.Collection;
import java.util.List;

public interface ClubRecordMemberRepository extends JpaRepository<ClubRecordMember, Long> {
    List<ClubRecordMember> findByRecordIdInOrderByPositionAscIdAsc(Collection<Long> recordIds);

    List<ClubRecordMember> findByRecordIdOrderByPositionAscIdAsc(Long recordId);

    List<ClubRecordMember> findByMemberId(Long memberId);

    void deleteByRecordId(Long recordId);

    /** Withdrawal: the link and the name go, the team's result stays. */
    @Modifying
    @Query("update ClubRecordMember m set m.memberId = null, m.displayName = '탈퇴한 회원' where m.memberId = :memberId")
    int anonymizeMember(@Param("memberId") Long memberId);
}
