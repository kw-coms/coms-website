package com.coms.backend.domain;

import jakarta.persistence.*;
import java.time.LocalDateTime;
import java.time.ZoneId;

@Entity
@Table(name = "study_groups")
public class StudyGroup {
    private static final ZoneId SEOUL = ZoneId.of("Asia/Seoul");

    public enum Status { PROPOSED, RECRUITING, ACTIVE, ENDED }
    public enum Kind { STUDY, CLUB }
    public enum JoinMode { OPEN, APPROVAL, INVITE }
    @Id @GeneratedValue(strategy = GenerationType.IDENTITY) private Long id;
    @Column(nullable = false, length = 120) private String name;
    @Column(columnDefinition = "TEXT") private String description;
    @Column(name = "topic_tags", length = 500) private String topicTags;
    @Column(name = "leader_student_id", length = 50) private String leaderStudentId;
    @Enumerated(EnumType.STRING) @Column(nullable = false, length = 10) private Kind kind = Kind.STUDY;
    @Enumerated(EnumType.STRING) @Column(name = "join_mode", nullable = false, length = 10) private JoinMode joinMode = JoinMode.APPROVAL;
    @Column(name = "schedule_days", length = 40) private String scheduleDays;
    @Column(name = "start_time", length = 5) private String startTime;
    @Column(name = "online_url", length = 300) private String onlineUrl;
    @Enumerated(EnumType.STRING) @Column(length = 20) private StudyInterest.Level level;
    @Column(name = "roadmap_node_id", length = 80) private String roadmapNodeId;
    @Column(length = 500) private String audience;
    @Column(length = 1000) private String preparation;
    @Column(name = "materials_open", nullable = false) private boolean materialsOpen;
    @Column(name = "invite_code", length = 64) private String inviteCode;
    @Column(nullable = false) private boolean hidden;
    @Column(nullable = false, length = 40) private String term;
    @Column(name = "schedule_text", length = 200) private String schedule;
    @Column(length = 200) private String place;
    private Integer capacity;
    @Enumerated(EnumType.STRING) @Column(nullable = false, length = 20) private Status status;
    @Column(name = "created_by", nullable = false, length = 50) private String createdBy;
    @Column(name = "created_at", nullable = false) private LocalDateTime createdAt = LocalDateTime.now(SEOUL);
    @Column(name = "updated_at", nullable = false) private LocalDateTime updatedAt = createdAt;
    @Version @Column(nullable = false) private long version;
    // Read-only here: bumped by a native update so chat traffic never bumps @Version (which edit forms compare).
    @Column(name = "room_seq", nullable = false, insertable = false, updatable = false, columnDefinition = "BIGINT NOT NULL DEFAULT 0") private long roomSeq;
    // The look is read-only here too, and written by native updates: changing it never bumps @Version.
    @Column(length = 10, insertable = false, updatable = false) private String color;
    @Column(name = "picture_small_name", length = 100, insertable = false, updatable = false) private String pictureSmallName;
    @Column(name = "picture_large_name", length = 100, insertable = false, updatable = false) private String pictureLargeName;
    @Column(name = "picture_updated_at", insertable = false, updatable = false) private LocalDateTime pictureUpdatedAt;
    @PreUpdate void touch() { updatedAt = LocalDateTime.now(SEOUL); }
    public Long getId() { return id; }
    public String getName() { return name; }
    public void setName(String value) { name = value; }
    public String getDescription() { return description; }
    public void setDescription(String value) { description = value; }
    public String getTopicTags() { return topicTags; }
    public void setTopicTags(String value) { topicTags = value; }
    public String getLeaderStudentId() { return leaderStudentId; }
    public void setLeaderStudentId(String value) { leaderStudentId = value; }
    public Kind getKind() { return kind; }
    public void setKind(Kind value) { kind = value; }
    public JoinMode getJoinMode() { return joinMode; }
    public void setJoinMode(JoinMode value) { joinMode = value; }
    public String getScheduleDays() { return scheduleDays; }
    public void setScheduleDays(String value) { scheduleDays = value; }
    public String getStartTime() { return startTime; }
    public void setStartTime(String value) { startTime = value; }
    public String getOnlineUrl() { return onlineUrl; }
    public void setOnlineUrl(String value) { onlineUrl = value; }
    public StudyInterest.Level getLevel() { return level; }
    public void setLevel(StudyInterest.Level value) { level = value; }
    public String getRoadmapNodeId() { return roadmapNodeId; }
    public void setRoadmapNodeId(String value) { roadmapNodeId = value; }
    public String getAudience() { return audience; }
    public void setAudience(String value) { audience = value; }
    public String getPreparation() { return preparation; }
    public void setPreparation(String value) { preparation = value; }
    public boolean isMaterialsOpen() { return materialsOpen; }
    public void setMaterialsOpen(boolean value) { materialsOpen = value; }
    public String getInviteCode() { return inviteCode; }
    public void setInviteCode(String value) { inviteCode = value; }
    public boolean isHidden() { return hidden; }
    public void setHidden(boolean value) { hidden = value; }
    public String getTerm() { return term; }
    public void setTerm(String value) { term = value; }
    public String getSchedule() { return schedule; }
    public void setSchedule(String value) { schedule = value; }
    public String getPlace() { return place; }
    public void setPlace(String value) { place = value; }
    public Integer getCapacity() { return capacity; }
    public void setCapacity(Integer value) { capacity = value; }
    public Status getStatus() { return status; }
    public void setStatus(Status value) { status = value; }
    public String getCreatedBy() { return createdBy; }
    public void setCreatedBy(String value) { createdBy = value; }
    public LocalDateTime getCreatedAt() { return createdAt; }
    public LocalDateTime getUpdatedAt() { return updatedAt; }
    public long getVersion() { return version; }
    public long getRoomSeq() { return roomSeq; }
    public String getColor() { return color; }
    public String getPictureSmallName() { return pictureSmallName; }
    public String getPictureLargeName() { return pictureLargeName; }
    public LocalDateTime getPictureUpdatedAt() { return pictureUpdatedAt; }
}
