package com.coms.backend.domain;

import jakarta.persistence.*;

@Entity
@Table(name = "community_post_images")
public class CommunityPostImage {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false)
    private Long postId;

    @Column(nullable = false, length = 255)
    private String storedName;

    @Column(length = 255)
    private String originalName;

    @Column(length = 100)
    private String mimeType;

    @Column(nullable = false)
    private int position;

    /** Bytes on disk, kept for the per-member upload quota. Rows from before the quota count as 0. */
    @Column(name = "file_size", nullable = false)
    private long fileSize;

    public CommunityPostImage() {}

    public CommunityPostImage(Long postId, String storedName, String originalName, String mimeType, int position) {
        this.postId = postId;
        this.storedName = storedName;
        this.originalName = originalName;
        this.mimeType = mimeType;
        this.position = position;
    }

    public Long getId() { return id; }
    public Long getPostId() { return postId; }
    public String getStoredName() { return storedName; }
    public String getOriginalName() { return originalName; }
    public String getMimeType() { return mimeType; }
    public int getPosition() { return position; }
    public long getFileSize() { return fileSize; }
    public void setFileSize(long fileSize) { this.fileSize = fileSize; }
}
