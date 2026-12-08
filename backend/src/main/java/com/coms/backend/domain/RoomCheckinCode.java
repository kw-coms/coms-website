package com.coms.backend.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

import java.time.LocalDateTime;

/** The one current room code, stored only as a SHA-256 hash. Rotating it replaces the row. */
@Entity
@Table(name = "room_checkin_code")
public class RoomCheckinCode {
    public static final short SINGLETON_ID = 1;

    @Id
    private Short id = SINGLETON_ID;

    @Column(name = "code_hash", nullable = false, length = 64)
    private String codeHash;

    @Column(name = "rotated_at", nullable = false)
    private LocalDateTime rotatedAt;

    @Column(name = "rotated_by_student_id", nullable = false, length = 50)
    private String rotatedByStudentId;

    protected RoomCheckinCode() {}

    public RoomCheckinCode(String codeHash, LocalDateTime rotatedAt, String rotatedByStudentId) {
        this.codeHash = codeHash;
        this.rotatedAt = rotatedAt;
        this.rotatedByStudentId = rotatedByStudentId;
    }

    public String getCodeHash() { return codeHash; }
    public void setCodeHash(String codeHash) { this.codeHash = codeHash; }
    public LocalDateTime getRotatedAt() { return rotatedAt; }
    public void setRotatedAt(LocalDateTime rotatedAt) { this.rotatedAt = rotatedAt; }
    public void setRotatedByStudentId(String rotatedByStudentId) { this.rotatedByStudentId = rotatedByStudentId; }
}
