package com.coms.backend.repository;

import com.coms.backend.domain.CustomReward;
import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.List;
import java.util.Optional;

public interface CustomRewardRepository extends JpaRepository<CustomReward, Long> {
    List<CustomReward> findAllByOrderByCreatedAtDescIdDesc();

    /** Row lock for the caller's transaction: grants, art changes and deletion of one reward go one at a time. */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select r from CustomReward r where r.id = :id")
    Optional<CustomReward> findWithLockById(@Param("id") Long id);

    @Query("select r.imageName from CustomReward r where r.imageName is not null")
    List<String> allImageNames();
}
