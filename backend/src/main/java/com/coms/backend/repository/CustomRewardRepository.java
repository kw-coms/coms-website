package com.coms.backend.repository;

import com.coms.backend.domain.CustomReward;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface CustomRewardRepository extends JpaRepository<CustomReward, Long> {
    List<CustomReward> findAllByOrderByCreatedAtDescIdDesc();
}
