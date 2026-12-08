package com.coms.backend.domain;

import jakarta.persistence.*;

import java.time.LocalDateTime;

/**
 * 모집이 열리면 알려 달라고 신청한 방문자(회원 아님). 이메일은 개인정보라 1년 뒤 지운다.
 * 두 토큰은 각각 확인용·수신 거부용으로만 쓰고, 서로 바꿔 쓸 수 없다.
 */
@Entity
@Table(name = "recruit_alert_subscribers")
public class RecruitAlertSubscriber {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    @Column(nullable = false, length = 254, unique = true)
    private String email;
    @Column(nullable = false, length = 60)
    private String name = "";
    @Column(nullable = false)
    private boolean confirmed;
    @Column(name = "confirm_token", length = 64)
    private String confirmToken;
    @Column(name = "unsubscribe_token", nullable = false, length = 64, unique = true)
    private String unsubscribeToken;
    @Column(name = "created_at", nullable = false)
    private LocalDateTime createdAt;
    @Column(name = "last_confirm_sent_at")
    private LocalDateTime lastConfirmSentAt;
    @Column(name = "confirmed_at")
    private LocalDateTime confirmedAt;
    @Column(name = "notified_at")
    private LocalDateTime notifiedAt;

    protected RecruitAlertSubscriber() {}

    public RecruitAlertSubscriber(String email, String name, String confirmToken, String unsubscribeToken, LocalDateTime now) {
        this.email = email;
        this.name = name;
        this.confirmToken = confirmToken;
        this.unsubscribeToken = unsubscribeToken;
        this.createdAt = now;
    }

    public Long getId() { return id; }
    public String getEmail() { return email; }
    public String getName() { return name; }
    public void setName(String name) { this.name = name; }
    public boolean isConfirmed() { return confirmed; }
    public String getConfirmToken() { return confirmToken; }
    public void setConfirmToken(String confirmToken) { this.confirmToken = confirmToken; }
    public String getUnsubscribeToken() { return unsubscribeToken; }
    public LocalDateTime getCreatedAt() { return createdAt; }
    public LocalDateTime getLastConfirmSentAt() { return lastConfirmSentAt; }
    public void setLastConfirmSentAt(LocalDateTime value) { this.lastConfirmSentAt = value; }
    public LocalDateTime getConfirmedAt() { return confirmedAt; }
    public LocalDateTime getNotifiedAt() { return notifiedAt; }
    public void setNotifiedAt(LocalDateTime value) { this.notifiedAt = value; }

    public void confirm(LocalDateTime now) {
        this.confirmed = true;
        this.confirmToken = null;
        this.confirmedAt = now;
    }
}
