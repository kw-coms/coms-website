package com.coms.backend.repository;

import com.coms.backend.domain.GroupNotice;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import java.util.List;

public interface GroupNoticeRepository extends JpaRepository<GroupNotice, Long> {
    List<GroupNotice> findByGroupIdAndPinnedTrueOrderByIdDesc(Long groupId, Pageable page);
    List<GroupNotice> findByGroupIdAndPinnedFalseOrderByIdDesc(Long groupId, Pageable page);
    List<GroupNotice> findByGroupIdAndPinnedFalseAndIdLessThanOrderByIdDesc(Long groupId, Long before, Pageable page);
    List<GroupNotice> findByAuthorMemberId(Long authorMemberId);
    long countByGroupIdAndPinnedTrue(Long groupId);
}
