package com.coms.backend.repository;

import com.coms.backend.domain.RoomBookingGate;
import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;

import java.util.Optional;

public interface RoomBookingGateRepository extends JpaRepository<RoomBookingGate, Short> {
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select g from RoomBookingGate g where g.id = 1")
    Optional<RoomBookingGate> lockGate();
}
