package com.coms.backend.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import jakarta.persistence.UniqueConstraint;

import java.time.LocalDateTime;

/** An event photo album: attached to one club activity, or created on its own by the staff. */
@Entity
@Table(name = "albums", uniqueConstraints = @UniqueConstraint(name = "uk_albums_activity", columnNames = "activity_id"))
public class Album {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false, length = 120)
    private String title;

    @Column(length = 500)
    private String description;

    @Column(name = "activity_id")
    private Long activityId;

    /** Set for a group album: only that group's members can see it, and it is never public. */
    @Column(name = "study_group_id")
    private Long studyGroupId;

    @Column(name = "event_date")
    private java.time.LocalDate eventDate;

    /** Members only until the staff publish it; public albums are visible to visitors as well. */
    @Column(name = "is_public", nullable = false)
    private boolean publicAlbum;

    @Column(name = "created_by_member_id")
    private Long createdByMemberId;

    @Column(name = "created_at", nullable = false, updatable = false)
    private LocalDateTime createdAt = LocalDateTime.now();

    public Long getId() { return id; }
    public String getTitle() { return title; }
    public void setTitle(String title) { this.title = title; }
    public String getDescription() { return description; }
    public void setDescription(String description) { this.description = description; }
    public Long getActivityId() { return activityId; }
    public void setActivityId(Long activityId) { this.activityId = activityId; }
    public Long getStudyGroupId() { return studyGroupId; }
    public void setStudyGroupId(Long studyGroupId) { this.studyGroupId = studyGroupId; }
    public java.time.LocalDate getEventDate() { return eventDate; }
    public void setEventDate(java.time.LocalDate eventDate) { this.eventDate = eventDate; }
    public boolean isPublicAlbum() { return publicAlbum; }
    public void setPublicAlbum(boolean publicAlbum) { this.publicAlbum = publicAlbum; }
    public Long getCreatedByMemberId() { return createdByMemberId; }
    public void setCreatedByMemberId(Long createdByMemberId) { this.createdByMemberId = createdByMemberId; }
    public LocalDateTime getCreatedAt() { return createdAt; }
}
