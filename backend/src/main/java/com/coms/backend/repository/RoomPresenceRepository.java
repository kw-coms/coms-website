package com.coms.backend.repository;

import com.coms.backend.domain.RoomPresence;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Optional;

public interface RoomPresenceRepository extends JpaRepository<RoomPresence, Long> {
    /** Stays that have not been ended by hand and started after {@code since} (the timeout edge). */
    List<RoomPresence> findByLeftAtIsNullAndCheckedInAtAfterOrderByCheckedInAtAsc(LocalDateTime since);

    Optional<RoomPresence> findFirstByMemberIdAndLeftAtIsNullAndCheckedInAtAfterOrderByCheckedInAtDesc(Long memberId, LocalDateTime since);

    List<RoomPresence> findByMemberIdAndLeftAtIsNull(Long memberId);

    @Modifying
    @Query("delete from RoomPresence p where p.memberId = :memberId")
    void deleteByMemberId(@Param("memberId") Long memberId);

    @Modifying
    @Query("delete from RoomPresence p where p.checkedInAt < :cutoff")
    int deleteOlderThan(@Param("cutoff") LocalDateTime cutoff);
}
