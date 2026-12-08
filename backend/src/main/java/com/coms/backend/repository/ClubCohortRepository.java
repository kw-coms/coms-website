package com.coms.backend.repository;

import com.coms.backend.domain.ClubCohort;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.Optional;

public interface ClubCohortRepository extends JpaRepository<ClubCohort, Long> {
    Optional<ClubCohort> findByGeneration(String generation);
}
