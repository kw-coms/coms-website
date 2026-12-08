package com.coms.backend.repository;

import com.coms.backend.domain.DuesPeriod;
import org.springframework.data.jpa.repository.*;
import org.springframework.data.repository.query.Param;
import java.time.LocalDate;
import java.util.List;

public interface DuesPeriodRepository extends JpaRepository<DuesPeriod, Long> {
    List<DuesPeriod> findAllByOrderByDueDateDescIdDesc();

    /** Claims today's reminder in one statement, so two concurrent clicks cannot both send. Returns 1 when claimed. */
    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query("update DuesPeriod p set p.lastRemindedOn = :today where p.id = :id and (p.lastRemindedOn is null or p.lastRemindedOn < :today)")
    int claimReminder(@Param("id") Long id, @Param("today") LocalDate today);
}
