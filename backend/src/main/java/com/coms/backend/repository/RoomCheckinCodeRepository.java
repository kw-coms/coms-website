package com.coms.backend.repository;

import com.coms.backend.domain.RoomCheckinCode;
import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;

import java.util.Optional;

public interface RoomCheckinCodeRepository extends JpaRepository<RoomCheckinCode, Short> {
    /** Rotation takes the row exclusively, so it waits for check-ins that are comparing the old code. */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    Optional<RoomCheckinCode> findLockedForUpdateById(Short id);

    /** A check-in holds the row shared while it compares the code and records the stay. */
    @Lock(LockModeType.PESSIMISTIC_READ)
    Optional<RoomCheckinCode> findLockedForReadById(Short id);
}
