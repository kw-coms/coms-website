package com.coms.backend.repository;

import com.coms.backend.domain.ClubCohort;
import org.springframework.data.jpa.repository.JpaRepository;

import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.List;
import java.util.Optional;

public interface ClubCohortRepository extends JpaRepository<ClubCohort, Long> {
    Optional<ClubCohort> findByGeneration(String generation);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select c from ClubCohort c where c.generation = :generation")
    Optional<ClubCohort> findWithLockByGeneration(@Param("generation") String generation);

    @Query("select c.coverName from ClubCohort c where c.coverName is not null")
    List<String> allCoverNames();

    @Query("select c.coverThumbName from ClubCohort c where c.coverThumbName is not null")
    List<String> allCoverThumbNames();
}
