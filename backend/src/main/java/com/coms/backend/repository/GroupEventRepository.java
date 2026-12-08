package com.coms.backend.repository;

import com.coms.backend.domain.GroupEvent;
import org.springframework.data.jpa.repository.JpaRepository;
import java.time.LocalDateTime;
import java.util.List;

public interface GroupEventRepository extends JpaRepository<GroupEvent, Long> {
    List<GroupEvent> findByGroupIdAndStartsAtGreaterThanEqualOrderByStartsAtAsc(Long groupId, LocalDateTime from);
    @org.springframework.data.jpa.repository.Modifying(clearAutomatically = true, flushAutomatically = true)
    @org.springframework.data.jpa.repository.Query("update GroupEvent e set e.sourcePollId = null where e.sourcePollId = :pollId")
    void detachPoll(@org.springframework.data.repository.query.Param("pollId") Long pollId);
    boolean existsBySourcePollId(Long pollId);
}
