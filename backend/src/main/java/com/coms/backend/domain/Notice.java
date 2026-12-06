package com.coms.backend.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Enumerated;
import jakarta.persistence.EnumType;
import jakarta.persistence.PreUpdate;
import jakarta.persistence.Table;
import jakarta.persistence.Version;
import org.hibernate.annotations.DynamicUpdate;

import java.time.LocalDateTime;
import java.time.temporal.ChronoUnit;

@Entity
@DynamicUpdate // A concurrent atomic view increment must survive an editorial write.
@Table(name = "notices")
public class Notice {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Version
    @Column(nullable = false)
    private long version;

    @Column(nullable = false)
    private String title;

    @Column(nullable = false, columnDefinition = "TEXT")
    private String content;

    @Column(nullable = false)
    private String author;

    @Column(name = "author_student_id", length = 64)
    private String authorStudentId;

    @Column(nullable = false)
    private boolean pinned = false;

    @Column(name = "public_visible", nullable = false)
    private boolean publicVisible = false;

    @Column(name = "pinned_at")
    private LocalDateTime pinnedAt;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false)
    private Category category = Category.GENERAL;

    @Column(name = "view_count", nullable = false)
    private long viewCount = 0;

    @Column(nullable = false)
    private LocalDateTime createdAt = LocalDateTime.now();

    @Column(nullable = false)
    private LocalDateTime updatedAt = LocalDateTime.now();

    @PreUpdate
    public void markEdited() {
        LocalDateTime now = LocalDateTime.now().truncatedTo(ChronoUnit.MICROS);
        updatedAt = now.isAfter(updatedAt) ? now : updatedAt.plus(1, ChronoUnit.MICROS);
    }

    public enum Category {
        GENERAL, STUDY, PROMOTION, SMALL_GROUP, JOB
    }

    public Long getId() { return id; }
    public long getVersion() { return version; }
    public String getTitle() { return title; }
    public void setTitle(String title) { this.title = title; }
    public String getContent() { return content; }
    public void setContent(String content) { this.content = content; }
    public String getAuthor() { return author; }
    public void setAuthor(String author) { this.author = author; }
    public String getAuthorStudentId() { return authorStudentId; }
    public void setAuthorStudentId(String authorStudentId) { this.authorStudentId = authorStudentId; }
    public boolean isPinned() { return pinned; }
    public boolean isPublicVisible() { return publicVisible; }
    public void setPublicVisible(boolean publicVisible) { this.publicVisible = publicVisible; }
    public void setPinned(boolean pinned) {
        if (pinned && !this.pinned) {
            this.pinnedAt = LocalDateTime.now();
        } else if (!pinned) {
            this.pinnedAt = null;
        }
        this.pinned = pinned;
    }
    public LocalDateTime getPinnedAt() { return pinnedAt; }
    public Category getCategory() { return category; }
    public void setCategory(Category category) { this.category = category; }
    public long getViewCount() { return viewCount; }
    public void setViewCount(long viewCount) { this.viewCount = viewCount; }
    public void incrementViewCount() { this.viewCount++; }
    public LocalDateTime getCreatedAt() { return createdAt; }
    public LocalDateTime getUpdatedAt() { return updatedAt; }
}
