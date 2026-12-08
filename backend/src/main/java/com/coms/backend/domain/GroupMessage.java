package com.coms.backend.domain;

import jakarta.persistence.*;
import java.time.LocalDateTime;

@Entity
@Table(name = "group_messages")
public class GroupMessage {
    @Id @GeneratedValue(strategy = GenerationType.IDENTITY) private Long id;
    @Column(name = "group_id", nullable = false) private Long groupId;
    /** Null on a tombstone (deleted message or purged author). */
    @Column(name = "author_member_id") private Long authorMemberId;
    @Column(nullable = false, length = 1000) private String body;
    @Column(name = "changed_seq", nullable = false) private long changedSeq;
    @Column(name = "created_at", nullable = false) private LocalDateTime createdAt;
    @Column(name = "deleted_at") private LocalDateTime deletedAt;
    public Long getId() { return id; }
    public Long getGroupId() { return groupId; }
    public void setGroupId(Long value) { groupId = value; }
    public Long getAuthorMemberId() { return authorMemberId; }
    public void setAuthorMemberId(Long value) { authorMemberId = value; }
    public String getBody() { return body; }
    public void setBody(String value) { body = value; }
    public long getChangedSeq() { return changedSeq; }
    public void setChangedSeq(long value) { changedSeq = value; }
    public LocalDateTime getCreatedAt() { return createdAt; }
    public void setCreatedAt(LocalDateTime value) { createdAt = value; }
    public LocalDateTime getDeletedAt() { return deletedAt; }
    public void setDeletedAt(LocalDateTime value) { deletedAt = value; }
}
