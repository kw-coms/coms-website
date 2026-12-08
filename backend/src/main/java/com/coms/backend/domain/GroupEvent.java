package com.coms.backend.domain;

import jakarta.persistence.*;
import java.time.LocalDateTime;
import java.time.ZoneId;

@Entity
@Table(name = "group_events")
public class GroupEvent {
    @Id @GeneratedValue(strategy = GenerationType.IDENTITY) private Long id;
    @Column(name = "group_id", nullable = false) private Long groupId;
    @Column(nullable = false, length = 160) private String title;
    @Column(name = "starts_at", nullable = false) private LocalDateTime startsAt;
    @Column(length = 200) private String place;
    @Column(name = "source_poll_id") private Long sourcePollId;
    @Column(name = "study_session_id") private Long studySessionId;
    @Column(name = "created_at", nullable = false) private LocalDateTime createdAt = LocalDateTime.now(ZoneId.of("Asia/Seoul"));
    public Long getId() { return id; }
    public Long getGroupId() { return groupId; }
    public void setGroupId(Long value) { groupId = value; }
    public String getTitle() { return title; }
    public void setTitle(String value) { title = value; }
    public LocalDateTime getStartsAt() { return startsAt; }
    public void setStartsAt(LocalDateTime value) { startsAt = value; }
    public String getPlace() { return place; }
    public void setPlace(String value) { place = value; }
    public Long getSourcePollId() { return sourcePollId; }
    public void setSourcePollId(Long value) { sourcePollId = value; }
    public Long getStudySessionId() { return studySessionId; }
    public void setStudySessionId(Long value) { studySessionId = value; }
    public LocalDateTime getCreatedAt() { return createdAt; }
}
