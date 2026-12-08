package com.coms.backend.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Index;
import jakarta.persistence.Table;

import java.time.LocalDate;
import java.time.LocalDateTime;

/** One team's result at a contest. Members' submissions start PENDING until the staff approve them. */
@Entity
@Table(name = "club_records", indexes = {
        @Index(name = "idx_club_records_status_date", columnList = "status, awarded_on"),
        @Index(name = "idx_club_records_submitter", columnList = "submitted_by_member_id")
})
public class ClubRecord {
    public enum Category { ALGORITHM, SECURITY, HACKATHON, CONTEST, OTHER }
    public enum Medal { GOLD, SILVER, BRONZE, NONE }
    public enum Status { PENDING, APPROVED, REJECTED }

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false, length = 120)
    private String title;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 20)
    private Category category;

    @Column(name = "awarded_on", nullable = false)
    private LocalDate awardedOn;

    @Column(nullable = false, length = 60)
    private String award;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 10)
    private Medal medal = Medal.NONE;

    @Column(name = "team_name", length = 80)
    private String teamName;

    @Column(name = "link_url", length = 500)
    private String linkUrl;

    @Column(name = "photo_name", length = 80)
    private String photoName;

    @Column(name = "thumb_name", length = 80)
    private String thumbName;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 10)
    private Status status = Status.APPROVED;

    // The member's primary key; cleared on withdrawal.
    @Column(name = "submitted_by_member_id")
    private Long submittedByMemberId;

    @Column(name = "reject_reason", length = 200)
    private String rejectReason;

    @Column(name = "created_at", nullable = false, updatable = false)
    private LocalDateTime createdAt = LocalDateTime.now();

    @Column(name = "updated_at", nullable = false)
    private LocalDateTime updatedAt = createdAt;

    public Long getId() { return id; }
    public String getTitle() { return title; }
    public void setTitle(String title) { this.title = title; }
    public Category getCategory() { return category; }
    public void setCategory(Category category) { this.category = category; }
    public LocalDate getAwardedOn() { return awardedOn; }
    public void setAwardedOn(LocalDate awardedOn) { this.awardedOn = awardedOn; }
    public String getAward() { return award; }
    public void setAward(String award) { this.award = award; }
    public Medal getMedal() { return medal; }
    public void setMedal(Medal medal) { this.medal = medal; }
    public String getTeamName() { return teamName; }
    public void setTeamName(String teamName) { this.teamName = teamName; }
    public String getLinkUrl() { return linkUrl; }
    public void setLinkUrl(String linkUrl) { this.linkUrl = linkUrl; }
    public String getPhotoName() { return photoName; }
    public void setPhotoName(String photoName) { this.photoName = photoName; }
    public String getThumbName() { return thumbName; }
    public void setThumbName(String thumbName) { this.thumbName = thumbName; }
    public Status getStatus() { return status; }
    public void setStatus(Status status) { this.status = status; }
    public Long getSubmittedByMemberId() { return submittedByMemberId; }
    public void setSubmittedByMemberId(Long submittedByMemberId) { this.submittedByMemberId = submittedByMemberId; }
    public String getRejectReason() { return rejectReason; }
    public void setRejectReason(String rejectReason) { this.rejectReason = rejectReason; }
    public LocalDateTime getCreatedAt() { return createdAt; }
    public LocalDateTime getUpdatedAt() { return updatedAt; }
    public void touch() { this.updatedAt = LocalDateTime.now(); }
}
