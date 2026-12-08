package com.coms.backend.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Index;
import jakarta.persistence.Table;
import jakarta.persistence.UniqueConstraint;

import java.time.LocalDateTime;

/** One browser/device registered for standard Web Push (RFC 8030/8291/8292). */
@Entity
@Table(name = "web_push_subscriptions",
        indexes = {
                @Index(name = "idx_web_push_subscriptions_member", columnList = "member_id"),
                @Index(name = "idx_web_push_subscriptions_family", columnList = "session_family")},
        uniqueConstraints = @UniqueConstraint(name = "uk_web_push_subscriptions_endpoint", columnNames = "endpoint"))
public class WebPushSubscription {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    // The member's primary key, not the 학번: a later signup that reuses the 학번 is a different member.
    @Column(name = "member_id", nullable = false)
    private Long memberId;

    @Column(nullable = false, length = 1024)
    private String endpoint;

    @Column(nullable = false, length = 128)
    private String p256dh;

    @Column(nullable = false, length = 64)
    private String auth;

    @Column(name = "created_at", nullable = false, updatable = false)
    private LocalDateTime createdAt = LocalDateTime.now();

    // The login session (refresh-session family) that registered this device. The subscription
    // lives and dies with it: logout, password change or expiry of the family removes the row.
    // Null only for legacy access tokens that carry no family.
    @Column(name = "session_family", length = 64)
    private String sessionFamily;

    @Column(name = "last_success_at")
    private LocalDateTime lastSuccessAt;

    @Column(name = "failure_count", nullable = false)
    private int failureCount;

    public Long getId() { return id; }
    public Long getMemberId() { return memberId; }
    public void setMemberId(Long memberId) { this.memberId = memberId; }
    public String getEndpoint() { return endpoint; }
    public void setEndpoint(String endpoint) { this.endpoint = endpoint; }
    public String getP256dh() { return p256dh; }
    public void setP256dh(String p256dh) { this.p256dh = p256dh; }
    public String getAuth() { return auth; }
    public void setAuth(String auth) { this.auth = auth; }
    public LocalDateTime getCreatedAt() { return createdAt; }
    public String getSessionFamily() { return sessionFamily; }
    public void setSessionFamily(String sessionFamily) { this.sessionFamily = sessionFamily; }
    public LocalDateTime getLastSuccessAt() { return lastSuccessAt; }
    public void setLastSuccessAt(LocalDateTime lastSuccessAt) { this.lastSuccessAt = lastSuccessAt; }
    public int getFailureCount() { return failureCount; }
    public void setFailureCount(int failureCount) { this.failureCount = failureCount; }
}
