package com.coms.backend.repository;

import com.coms.backend.domain.EquipmentLoan;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.Collection;
import java.util.List;
import java.util.Optional;

public interface EquipmentLoanRepository extends JpaRepository<EquipmentLoan, Long> {
    List<EquipmentLoan> findByMemberIdOrderByRequestedAtDesc(Long memberId);

    List<EquipmentLoan> findByStatusInOrderByRequestedAtDesc(Collection<EquipmentLoan.Status> statuses);

    List<EquipmentLoan> findTop50ByStatusInOrderByRequestedAtDesc(Collection<EquipmentLoan.Status> statuses);

    List<EquipmentLoan> findByEquipmentIdAndStatus(Long equipmentId, EquipmentLoan.Status status);

    boolean existsByEquipmentId(Long equipmentId);

    long countByMemberIdAndStatusIn(Long memberId, Collection<EquipmentLoan.Status> statuses);

    /** Plain values, not entities: after the equipment lock is taken the loan is read again, never from this session's cache. */
    @Query("select l.equipmentId from EquipmentLoan l where l.id = :id")
    Optional<Long> findEquipmentId(@Param("id") Long id);

    @Query("select l.equipmentId from EquipmentLoan l where l.id = :id and l.memberId = :memberId")
    Optional<Long> findEquipmentIdForMember(@Param("id") Long id, @Param("memberId") Long memberId);

    /** Approved loans that may hold a unit in [start, end]: dates overlap, or the loan is overdue and still out. */
    @Query("select l from EquipmentLoan l where l.equipmentId = :equipmentId and l.status = 'APPROVED' "
            + "and l.id <> :excludeId and l.startDate <= :end and (l.dueDate >= :start or l.dueDate < :today)")
    List<EquipmentLoan> findHolding(@Param("equipmentId") Long equipmentId, @Param("start") LocalDate start, @Param("end") LocalDate end,
                                    @Param("today") LocalDate today, @Param("excludeId") Long excludeId);

    @Query("select l.id from EquipmentLoan l where l.status = 'APPROVED' and l.dueDate < :today "
            + "and l.memberId is not null and (l.overdueNotifiedOn is null or l.overdueNotifiedOn < :today)")
    List<Long> findOverdueIds(@Param("today") LocalDate today);

    /** Takes today's reminder for one loan, only while it is still out and overdue; returns 1 for the one caller that got it. */
    @org.springframework.transaction.annotation.Transactional
    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query("update EquipmentLoan l set l.overdueNotifiedOn = :today where l.id = :id and l.status = 'APPROVED' and l.dueDate < :today "
            + "and (l.overdueNotifiedOn is null or l.overdueNotifiedOn < :today)")
    int claimOverdueNotice(@Param("id") Long id, @Param("today") LocalDate today);

    /** A removed member: everything but a unit still out goes. */
    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query("delete from EquipmentLoan l where l.memberId = :memberId and l.status <> 'APPROVED'")
    void deleteFinishedByMemberId(@Param("memberId") Long memberId);

    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query("update EquipmentLoan l set l.memberId = null where l.memberId = :memberId and l.status = 'APPROVED'")
    void detachOutstandingByMemberId(@Param("memberId") Long memberId);

    /** Finished loans are kept from the time they ended; an unanswered request from its last day. An approved loan never returned stays. */
    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query("delete from EquipmentLoan l where (l.status in ('RETURNED', 'REJECTED', 'CANCELLED') and l.closedAt < :cutoff) "
            + "or (l.status = 'REQUESTED' and l.dueDate < :cutoffDate)")
    int deleteFinishedBefore(@Param("cutoff") LocalDateTime cutoff, @Param("cutoffDate") LocalDate cutoffDate);
}
