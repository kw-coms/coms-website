package com.coms.backend.domain;

import jakarta.persistence.*;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.List;
import org.hibernate.annotations.BatchSize;

@Entity
@Table(name = "study_sessions", uniqueConstraints = @UniqueConstraint(name = "uk_study_session_round", columnNames = {"group_id", "round_no"}))
public class StudySession {
    @Id @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    @Column(name = "group_id", nullable = false)
    private Long groupId;
    @Column(name = "round_no", nullable = false)
    private int roundNo;
    @Column(name = "session_date", nullable = false)
    private LocalDate date;
    @Column(nullable = false, length = 160)
    private String topic;
    @Column(columnDefinition = "TEXT")
    private String notes;
    /** What was done, readable by every full member; {@link #notes} stay with the study. */
    @Column(columnDefinition = "TEXT")
    private String log;
    @Column(name = "start_time", length = 5)
    private String startTime;
    @Column(length = 200)
    private String place;
    @Column(columnDefinition = "TEXT")
    private String homework;
    @Column(name = "homework_due_at")
    private LocalDateTime homeworkDueAt;
    @Column(name = "homework_reminded_at")
    private LocalDateTime homeworkRemindedAt;
    @ElementCollection
    @BatchSize(size = 50)
    @CollectionTable(name = "study_session_links", joinColumns = @JoinColumn(name = "session_id"))
    @OrderColumn(name = "position", nullable = false)
    private List<StudySessionLink> links = new ArrayList<>();
    @Column(name = "created_at", nullable = false)
    private LocalDateTime createdAt = LocalDateTime.now(ZoneId.of("Asia/Seoul"));
    @Version @Column(nullable = false)
    private long version;

    public Long getId() { return id; }
    public Long getGroupId() { return groupId; }
    public void setGroupId(Long groupId) { this.groupId = groupId; }
    public int getRoundNo() { return roundNo; }
    public void setRoundNo(int roundNo) { this.roundNo = roundNo; }
    public LocalDate getDate() { return date; }
    public void setDate(LocalDate date) { this.date = date; }
    public String getTopic() { return topic; }
    public void setTopic(String topic) { this.topic = topic; }
    public String getNotes() { return notes; }
    public void setNotes(String notes) { this.notes = notes; }
    public String getLog() { return log; }
    public void setLog(String log) { this.log = log; }
    public String getStartTime() { return startTime; }
    public void setStartTime(String startTime) { this.startTime = startTime; }
    public String getPlace() { return place; }
    public void setPlace(String place) { this.place = place; }
    public String getHomework() { return homework; }
    public LocalDateTime getHomeworkDueAt() { return homeworkDueAt; }
    /** A changed deadline may be reminded of again. */
    public void setHomework(String homework, LocalDateTime dueAt) {
        if (!java.util.Objects.equals(homeworkDueAt, dueAt)) homeworkRemindedAt = null;
        this.homework = homework;
        this.homeworkDueAt = dueAt;
    }
    public LocalDateTime getHomeworkRemindedAt() { return homeworkRemindedAt; }
    public List<StudySessionLink> getLinks() { return links; }
    public void setLinks(List<StudySessionLink> links) { this.links.clear(); this.links.addAll(links); }
    public LocalDateTime getCreatedAt() { return createdAt; }
    public long getVersion() { return version; }
}
