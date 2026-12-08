package com.coms.backend.repository;

import com.coms.backend.domain.EquipmentLoan;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.time.LocalDate;
import java.util.List;

public interface EquipmentLoanRepository extends JpaRepository<EquipmentLoan, Long> {
    List<EquipmentLoan> findByMemberIdOrderByRequestedAtDesc(Long memberId);

    List<EquipmentLoan> findTop300ByOrderByRequestedAtDesc();

    /** A plain value, not an entity: after the lock is taken the loan is read again, never from this session's cache. */
    @Query("select l.equipmentId from EquipmentLoan l where l.id = :id")
    java.util.Optional<Long> findEquipmentId(@Param("id") Long id);

    boolean existsByEquipmentIdAndStatusIn(Long equipmentId, List<EquipmentLoan.Status> statuses);

    /**
     * Approved loans that hold a unit in [start, end]: dates overlap, or the loan is overdue and
     * still not returned (the unit is out for any later period too).
     */
    @Query("select count(l) from EquipmentLoan l where l.equipmentId = :equipmentId and l.status = 'APPROVED' "
            + "and l.id <> :excludeId and l.startDate <= :end and (l.dueDate >= :start or l.dueDate < :today)")
    long countHolding(@Param("equipmentId") Long equipmentId, @Param("start") LocalDate start, @Param("end") LocalDate end,
                      @Param("today") LocalDate today, @Param("excludeId") Long excludeId);

    @Query("select l from EquipmentLoan l where l.status = 'APPROVED' and l.dueDate < :today "
            + "and (l.overdueNotifiedOn is null or l.overdueNotifiedOn < :today)")
    List<EquipmentLoan> findOverdueToNotify(@Param("today") LocalDate today);

    @Modifying
    @Query("delete from EquipmentLoan l where l.memberId = :memberId")
    void deleteByMemberId(@Param("memberId") Long memberId);

    /** Finished records only: an approved loan that was never returned is still out. */
    @Modifying
    @Query("delete from EquipmentLoan l where l.status <> 'APPROVED' and l.dueDate < :cutoff")
    int deleteFinishedBefore(@Param("cutoff") LocalDate cutoff);
}
