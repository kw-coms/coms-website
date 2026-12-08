package com.coms.backend.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

import java.time.LocalDateTime;

/** A member's profile photo: two square JPEGs this server re-encoded (96 and 400 px); the upload itself is not kept. */
@Entity
@Table(name = "member_avatars")
public class MemberAvatar {
    @Id
    @Column(name = "student_id", nullable = false)
    private String studentId;

    @Column(name = "small_name", nullable = false, length = 80)
    private String smallName;

    @Column(name = "large_name", nullable = false, length = 80)
    private String largeName;

    @Column(name = "updated_at", nullable = false)
    private LocalDateTime updatedAt;

    public String getStudentId() { return studentId; }
    public void setStudentId(String studentId) { this.studentId = studentId; }
    public String getSmallName() { return smallName; }
    public void setSmallName(String smallName) { this.smallName = smallName; }
    public String getLargeName() { return largeName; }
    public void setLargeName(String largeName) { this.largeName = largeName; }
    public LocalDateTime getUpdatedAt() { return updatedAt; }
    public void setUpdatedAt(LocalDateTime updatedAt) { this.updatedAt = updatedAt; }
}
