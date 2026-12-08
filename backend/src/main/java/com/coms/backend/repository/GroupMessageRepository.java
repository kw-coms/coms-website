package com.coms.backend.repository;

import com.coms.backend.domain.GroupMessage;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.*;
import org.springframework.data.repository.query.Param;
import java.util.Collection;
import java.util.List;

public interface GroupMessageRepository extends JpaRepository<GroupMessage, Long> {
    List<GroupMessage> findByGroupIdOrderByIdDesc(Long groupId, Pageable page);
    List<GroupMessage> findByGroupIdAndIdLessThanOrderByIdDesc(Long groupId, Long before, Pageable page);
    List<GroupMessage> findByGroupIdAndChangedSeqGreaterThanOrderByChangedSeqAsc(Long groupId, long since, Pageable page);
    List<GroupMessage> findByAuthorMemberId(Long authorMemberId);

    /** One row per group with unread messages: [groupId, count]. Own messages and tombstones never count. */
    @Query("select m.groupId, count(m) from GroupMessage m where m.groupId in :groupIds and m.deletedAt is null "
            + "and m.authorMemberId <> :memberId and m.id > coalesce((select r.lastReadMessageId from GroupReadState r "
            + "where r.groupId = m.groupId and r.memberId = :memberId), 0L) group by m.groupId")
    List<Object[]> unreadCounts(@Param("groupIds") Collection<Long> groupIds, @Param("memberId") Long memberId);
}
