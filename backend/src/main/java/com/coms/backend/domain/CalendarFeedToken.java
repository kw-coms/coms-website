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
    @Column(name = "member_id")
    private Long memberId;
    @Column(name = "token_hash", nullable = false, unique = true, length = 64)
    private String tokenHash;
    @Column(name = "member_token_version", nullable = false)
    private int memberTokenVersion;
    @Column(name = "created_at", nullable = false)
    private LocalDateTime createdAt;

    protected CalendarFeedToken() {}

    public CalendarFeedToken(Long memberId, String tokenHash, int memberTokenVersion, LocalDateTime createdAt) {
        this.memberTokenVersion = memberTokenVersion;
        this.memberId = memberId;
        this.tokenHash = tokenHash;
        this.createdAt = createdAt;
    }

    public Long getMemberId() { return memberId; }
    public int getMemberTokenVersion() { return memberTokenVersion; }
    public String getTokenHash() { return tokenHash; }
}
