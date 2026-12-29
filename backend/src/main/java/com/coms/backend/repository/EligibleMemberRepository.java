package com.coms.backend.repository;

import com.coms.backend.domain.EligibleMember;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import jakarta.persistence.LockModeType;
import java.util.Collection;
import java.util.List;
import java.util.Optional;

public interface EligibleMemberRepository extends JpaRepository<EligibleMember, Long> {
    @Query("select m.id, peer from EligibleMember m join m.distinctPeers peer")
    List<Object[]> distinctRosterPairs();

    List<EligibleMember> findAllByOrderByStudentIdAscNameAsc();
    Optional<EligibleMember> findByStudentId(String studentId);
    List<EligibleMember> findByStudentIdIn(Collection<String> studentIds);
    Optional<EligibleMember> findByNameAndPhone(String name, String phone);

    /** 존재만 본다. 같은 (이름, 전화번호) 행이 둘 이상이어도 터지지 않는다 —
     *  V6 의 UNIQUE 는 CREATE TABLE IF NOT EXISTS 안에 있어서 Hibernate 가 만든 스키마에는 없다. */
    boolean existsByNameAndPhone(String name, String phone);
    Optional<EligibleMember> findByVerificationKey(String verificationKey);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select member from EligibleMember member where member.id = :id")
    Optional<EligibleMember> findByIdForUpdate(@Param("id") long id);

    // A row without a 학번 counts as another row.
    @Query("""
            select count(member) > 0 from EligibleMember member
            where lower(member.email) = lower(:email) and (member.studentId is null or member.studentId <> :studentId)
            """)
    boolean emailUsedByAnotherRow(@Param("email") String email, @Param("studentId") String studentId);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    List<EligibleMember> findAllByNameAndAdmissionYear(String name, Integer admissionYear);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    List<EligibleMember> findAllByName(String name);

    /** 가입 신청(pending_signups)이 명부 행을 가리킨다. 행을 지우기 전에 그 행으로 낸 신청을 먼저 지운다. */
    @Query("select count(p) from PendingSignup p where p.eligibleMember.id in :ids")
    long pendingRosterCount(@Param("ids") Collection<Long> ids);

    @Modifying
    @Query("delete from PendingSignup pending where pending.eligibleMember.id = :id")
    int deletePendingSignupsFor(@Param("id") long id);
}
