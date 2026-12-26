package com.coms.backend.repository;

import com.coms.backend.domain.RewardGrant;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;

import java.util.List;
import java.util.Optional;

public interface RewardGrantRepository extends JpaRepository<RewardGrant, Long> {
    List<RewardGrant> findByStudentIdOrderByGrantedAtDescIdDesc(String studentId);

    List<RewardGrant> findByRewardIdOrderByGrantedAtDescIdDesc(Long rewardId);

    Optional<RewardGrant> findByRewardIdAndStudentId(Long rewardId, String studentId);

    List<RewardGrant> findByRewardIdAndStudentIdIn(Long rewardId, java.util.Collection<String> studentIds);

    List<RewardGrant> findByStudentIdIn(java.util.Collection<String> studentIds);

    void deleteByStudentId(String studentId);

    void deleteByRewardId(Long rewardId);

    /** One row per reward: [rewardId, holders]. */
    @Query("select g.rewardId, count(g) from RewardGrant g group by g.rewardId")
    List<Object[]> counts();
}
