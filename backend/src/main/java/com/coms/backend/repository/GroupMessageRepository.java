package com.coms.backend.repository;

import com.coms.backend.domain.GroupMessage;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.*;
import org.springframework.data.repository.query.Param;
import java.util.List;

public interface GroupMessageRepository extends JpaRepository<GroupMessage, Long> {
    List<GroupMessage> findByGroupIdOrderByIdDesc(Long groupId, Pageable page);
    List<GroupMessage> findByGroupIdAndIdLessThanOrderByIdDesc(Long groupId, Long before, Pageable page);
    List<GroupMessage> findByGroupIdAndIdGreaterThanOrderByIdAsc(Long groupId, Long after, Pageable page);
    @Query("select count(m) from GroupMessage m where m.groupId = :groupId and m.deletedAt is null "
            + "and m.authorStudentId <> :studentId and m.id > :lastRead")
    long countUnread(@Param("groupId") Long groupId, @Param("studentId") String studentId, @Param("lastRead") long lastRead);
    @Query("select m.id from GroupMessage m where m.groupId = :groupId and m.deletedAt >= :since order by m.id")
    List<Long> findDeletedIdsSince(@Param("groupId") Long groupId, @Param("since") java.time.LocalDateTime since);
    void deleteByAuthorStudentId(String authorStudentId);
}
