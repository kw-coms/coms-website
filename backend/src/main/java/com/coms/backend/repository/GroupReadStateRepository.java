package com.coms.backend.repository;

import com.coms.backend.domain.GroupReadState;
import org.springframework.data.jpa.repository.*;
import org.springframework.data.repository.query.Param;

public interface GroupReadStateRepository extends JpaRepository<GroupReadState, Long> {
    void deleteByMemberId(Long memberId);

    /**
     * Creates the row when missing. Portable SQL (no ON CONFLICT), so it is only race-free while the caller holds
     * the member's row lock; only that member's own requests can race on this (group, member) key.
     */
    @Modifying
    @Query(value = "insert into group_read_states (group_id, member_id, last_read_message_id) select :groupId, :memberId, 0 "
            + "where not exists (select 1 from group_read_states where group_id = :groupId and member_id = :memberId)", nativeQuery = true)
    int ensure(@Param("groupId") Long groupId, @Param("memberId") Long memberId);

    /** Only ever moves forward, whatever order concurrent requests land in. */
    @Modifying
    @Query(value = "update group_read_states set last_read_message_id = greatest(last_read_message_id, :lastId) "
            + "where group_id = :groupId and member_id = :memberId", nativeQuery = true)
    int advance(@Param("groupId") Long groupId, @Param("memberId") Long memberId, @Param("lastId") long lastId);
}
