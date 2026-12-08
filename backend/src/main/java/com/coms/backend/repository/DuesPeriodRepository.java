package com.coms.backend.repository;

import com.coms.backend.domain.DuesPeriod;
import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.*;
import org.springframework.data.repository.query.Param;
import java.util.List;
import java.util.Optional;

public interface DuesPeriodRepository extends JpaRepository<DuesPeriod, Long> {
    List<DuesPeriod> findAllByOrderByDueDateDescIdDesc();
    List<DuesPeriod> findByDueDateBetween(java.time.LocalDate from, java.time.LocalDate to);

    /** Every write to a period or its rows (edits, payments, targets, reminders) starts with this lock. */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select p from DuesPeriod p where p.id = :id")
    Optional<DuesPeriod> findByIdForUpdate(@Param("id") Long id);
}
