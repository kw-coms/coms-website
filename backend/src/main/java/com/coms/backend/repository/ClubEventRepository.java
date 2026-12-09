package com.coms.backend.repository;

import com.coms.backend.domain.ClubEvent;
import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Optional;

public interface ClubEventRepository extends JpaRepository<ClubEvent, Long> {
    /** The event, locked until the transaction ends: one member's votes and RSVPs for it go one at a time. */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select e from ClubEvent e where e.id = :id")
    Optional<ClubEvent> findByIdForUpdate(@Param("id") Long id);

    List<ClubEvent> findAllByOrderByCreatedAtDesc();
    List<ClubEvent> findByStartsAtGreaterThanEqualAndStartsAtLessThan(LocalDateTime from, LocalDateTime to);
}
