package com.coms.backend.repository;

import com.coms.backend.domain.GroupNotice;
import org.springframework.data.jpa.repository.JpaRepository;
import java.util.List;

public interface GroupNoticeRepository extends JpaRepository<GroupNotice, Long> {
    List<GroupNotice> findByGroupIdOrderByPinnedDescIdDesc(Long groupId);
    List<GroupNotice> findByAuthorStudentId(String authorStudentId);
}
