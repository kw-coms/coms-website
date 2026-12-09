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
    List<GroupEvent> findByGroupIdIn(java.util.Collection<Long> groupIds);
    boolean existsBySourcePollId(Long pollId);
    @org.springframework.data.jpa.repository.Query("select e.sourcePollId from GroupEvent e where e.sourcePollId in :ids")
    java.util.List<Long> confirmedPollIds(@org.springframework.data.repository.query.Param("ids") java.util.Collection<Long> ids);
    java.util.List<GroupEvent> findByStudySessionId(Long studySessionId);
    java.util.List<GroupEvent> findByGroupIdAndStudySessionIdIsNotNull(Long groupId);
}
