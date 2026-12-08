package com.coms.backend.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.LocalDateTime;

/** A member's calendar subscription address. Only the SHA-256 hash of the token is kept. */
@Entity
@Table(name = "calendar_feed_tokens")
public class CalendarFeedToken {
    @Id
    @Column(name = "student_id", length = 50)
    private String studentId;
    @Column(name = "token_hash", nullable = false, unique = true, length = 64)
    private String tokenHash;
    @Column(name = "created_at", nullable = false)
    private LocalDateTime createdAt;

    protected CalendarFeedToken() {}

    public CalendarFeedToken(String studentId, String tokenHash, LocalDateTime createdAt) {
        this.studentId = studentId;
        this.tokenHash = tokenHash;
        this.createdAt = createdAt;
    }

    public String getStudentId() { return studentId; }
    public String getTokenHash() { return tokenHash; }
}
