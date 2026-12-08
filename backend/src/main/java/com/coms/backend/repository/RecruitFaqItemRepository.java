package com.coms.backend.repository;

import com.coms.backend.domain.RecruitFaqItem;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface RecruitFaqItemRepository extends JpaRepository<RecruitFaqItem, Long> {
    List<RecruitFaqItem> findAllByOrderBySortOrderAscIdAsc();
}
