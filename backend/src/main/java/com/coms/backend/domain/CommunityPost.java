package com.coms.backend.domain;

import jakarta.persistence.*;
import java.time.LocalDateTime;

@Entity
@Table(name = "community_posts")
public class CommunityPost {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false)
    private String title;

    @Column(nullable = false, columnDefinition = "TEXT")
    private String content;

    @Column(nullable = false)
    private String authorStudentId;

    @Column(nullable = false)
    private String authorName;

    @Column(name = "anonymous_name", length = 20)
    private String anonymousName;

    @Column(name = "ip_address", length = 80)
    private String ipAddress;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false)
    private Category category = Category.GENERAL;

    private String imageStoredName;

    private String imageOriginalName;

    private String imageMimeType;

    @Column(nullable = false)
    private long imageFileSize = 0;

    @Column(nullable = false)
    private long viewCount = 0;

    @Column(nullable = false)
    private LocalDateTime createdAt = LocalDateTime.now();

    @Column(nullable = false)
    private LocalDateTime updatedAt = LocalDateTime.now();

    @Column(nullable = false)
    private boolean edited = false;

    @Column(nullable = false)
    private boolean pinned = false;

    @Column(name = "pinned_at")
    private LocalDateTime pinnedAt;

    // Set when 회장 replaces only the displayed author name. Responses then show the stored
    // authorName as written instead of the linked member's current name.
    // The default is spelled out so that ddl-auto=update (the dev profile) can add the column
    // to a table that already has rows; it matches what V94 creates in production.
    @Column(name = "author_name_overridden", nullable = false, columnDefinition = "BOOLEAN NOT NULL DEFAULT FALSE")
    private boolean authorNameOverridden = false;

    public void markEdited(LocalDateTime updatedAt) {
        edited = true;
        this.updatedAt = updatedAt;
    }

    public enum Category {
        GENERAL, QUESTION, INFO, ANONYMOUS
    }

    public Long getId() { return id; }
    public String getTitle() { return title; }
    public void setTitle(String title) { this.title = title; }
    public String getContent() { return content; }
    public void setContent(String content) { this.content = content; }
    public String getAuthorStudentId() { return authorStudentId; }
    public void setAuthorStudentId(String authorStudentId) { this.authorStudentId = authorStudentId; }
    public String getAuthorName() { return authorName; }
    public void setAuthorName(String authorName) { this.authorName = authorName; }
    public String getAnonymousName() { return anonymousName; }
    public void setAnonymousName(String anonymousName) { this.anonymousName = anonymousName; }
    public String getIpAddress() { return ipAddress; }
    public void setIpAddress(String ipAddress) { this.ipAddress = ipAddress; }
    public Category getCategory() { return category; }
    public void setCategory(Category category) { this.category = category; }
    public String getImageStoredName() { return imageStoredName; }
    public void setImageStoredName(String imageStoredName) { this.imageStoredName = imageStoredName; }
    public String getImageOriginalName() { return imageOriginalName; }
    public void setImageOriginalName(String imageOriginalName) { this.imageOriginalName = imageOriginalName; }
    public String getImageMimeType() { return imageMimeType; }
    public void setImageMimeType(String imageMimeType) { this.imageMimeType = imageMimeType; }
    public long getImageFileSize() { return imageFileSize; }
    public void setImageFileSize(long imageFileSize) { this.imageFileSize = imageFileSize; }
    public long getViewCount() { return viewCount; }
    public void setViewCount(long viewCount) { this.viewCount = viewCount; }
    public void incrementViewCount() { this.viewCount++; }
    public LocalDateTime getCreatedAt() { return createdAt; }
    public void setCreatedAt(LocalDateTime createdAt) { this.createdAt = createdAt; }
    public LocalDateTime getUpdatedAt() { return updatedAt; }
    public void setUpdatedAt(LocalDateTime updatedAt) { this.updatedAt = updatedAt; }
    public boolean isEdited() { return edited; }
    public void setEdited(boolean edited) { this.edited = edited; }
    public boolean isPinned() { return pinned; }
    public void setPinned(boolean pinned) {
        if (pinned && !this.pinned) {
            this.pinnedAt = LocalDateTime.now();
        } else if (!pinned) {
            this.pinnedAt = null;
        }
        this.pinned = pinned;
    }
    public LocalDateTime getPinnedAt() { return pinnedAt; }
    /** Puts a pin back exactly as it was archived; setPinned would stamp the current time. */
    public void restorePinned(LocalDateTime pinnedAt) {
        this.pinned = true;
        this.pinnedAt = pinnedAt;
    }
    public boolean isAuthorNameOverridden() { return authorNameOverridden; }
    public void setAuthorNameOverridden(boolean authorNameOverridden) { this.authorNameOverridden = authorNameOverridden; }
}
