package com.coms.backend.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Index;
import jakarta.persistence.Table;

import java.time.LocalDateTime;

/** One stored photo: only the re-encoded display and thumbnail files exist, never the original. */
@Entity
@Table(name = "album_photos", indexes = {
        @Index(name = "idx_album_photos_album", columnList = "album_id"),
        @Index(name = "idx_album_photos_uploader", columnList = "uploader_member_id, created_at")
})
public class AlbumPhoto {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "album_id", nullable = false)
    private Long albumId;

    // The member's primary key, so withdrawal removes exactly this member's photos.
    @Column(name = "uploader_member_id", nullable = false)
    private Long uploaderMemberId;

    @Column(name = "uploader_name", nullable = false, length = 60)
    private String uploaderName;

    @Column(name = "stored_name", nullable = false, length = 80)
    private String storedName;

    @Column(name = "thumb_name", nullable = false, length = 80)
    private String thumbName;

    @Column(name = "size_bytes", nullable = false)
    private long sizeBytes;

    @Column(nullable = false)
    private int width;

    @Column(nullable = false)
    private int height;

    @Column(name = "created_at", nullable = false, updatable = false)
    private LocalDateTime createdAt = LocalDateTime.now();

    public Long getId() { return id; }
    public Long getAlbumId() { return albumId; }
    public void setAlbumId(Long albumId) { this.albumId = albumId; }
    public Long getUploaderMemberId() { return uploaderMemberId; }
    public void setUploaderMemberId(Long uploaderMemberId) { this.uploaderMemberId = uploaderMemberId; }
    public String getUploaderName() { return uploaderName; }
    public void setUploaderName(String uploaderName) { this.uploaderName = uploaderName; }
    public String getStoredName() { return storedName; }
    public void setStoredName(String storedName) { this.storedName = storedName; }
    public String getThumbName() { return thumbName; }
    public void setThumbName(String thumbName) { this.thumbName = thumbName; }
    public long getSizeBytes() { return sizeBytes; }
    public void setSizeBytes(long sizeBytes) { this.sizeBytes = sizeBytes; }
    public int getWidth() { return width; }
    public void setWidth(int width) { this.width = width; }
    public int getHeight() { return height; }
    public void setHeight(int height) { this.height = height; }
    public LocalDateTime getCreatedAt() { return createdAt; }
    public void setCreatedAt(LocalDateTime createdAt) { this.createdAt = createdAt; }
}
