package com.coms.backend.domain;

import jakarta.persistence.*;
import java.time.LocalDateTime;

/**
 * One queued notification mail (outbox row). Rows are written in the transaction that creates the
 * notification and sent later by {@code NotificationEmailService.drain}, so a rolled-back action
 * never mails anyone and a slow SMTP server never holds a request thread.
 */
@Entity
@Table(name = "notification_email_outbox", uniqueConstraints = @jakarta.persistence.UniqueConstraint(name = "uk_notification_email_dedupe_key", columnNames = "dedupe_key"))
public class NotificationEmail {

    /** Email preference categories. Comment and reply mail goes out as one daily digest. */
    public enum Category {
        NOTICE("새 공지", false),
        CLUB_EVENT("새 일정", false),
        EVENT_REMINDER("일정 전날 알림", false),
        COMMENT_ON_POST("내 글의 새 댓글", true),
        REPLY_ON_COMMENT("내 댓글의 새 답글", true),
        MODERATION("내 글 처리 결과", false),
        WEEKLY_DIGEST("주간 소식", false);

        private final String label;
        private final boolean digest;

        Category(String label, boolean digest) {
            this.label = label;
            this.digest = digest;
        }

        public String label() { return label; }
        public boolean digest() { return digest; }
    }

    public enum Status {
        PENDING,
        /** Claimed by one backend instance for sending; a claim that is never finished expires. */
        SENDING,
        SENT,
        /** Sent inside another row's digest mail; not counted again against the daily cap. */
        MERGED,
        FAILED,
        /** Dropped at send time: email no longer verified, or the category was turned off. */
        SKIPPED
    }

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false, length = 50)
    private String recipientStudentId;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 30)
    private Category category;

    @Column(nullable = false, length = 200)
    private String subject;

    @Column(nullable = false, length = 1000)
    private String body;

    @Column(length = 500)
    private String linkPath;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 20)
    private Status status = Status.PENDING;

    @Column(nullable = false)
    private int attempts;

    @Column(nullable = false)
    private LocalDateTime nextAttemptAt;

    private LocalDateTime sentAt;

    @Column(nullable = false)
    private LocalDateTime createdAt;

    /** Set for mail that must go out once per key (weekly digest: week + recipient); null otherwise. */
    @Column(name = "dedupe_key", length = 100)
    private String dedupeKey;

    public NotificationEmail() {
    }

    public NotificationEmail(String recipientStudentId, Category category, String subject, String body,
                             String linkPath, LocalDateTime createdAt, LocalDateTime nextAttemptAt) {
        this.recipientStudentId = recipientStudentId;
        this.category = category;
        this.subject = subject;
        this.body = body;
        this.linkPath = linkPath;
        this.createdAt = createdAt;
        this.nextAttemptAt = nextAttemptAt;
    }

    public void setDedupeKey(String dedupeKey) { this.dedupeKey = dedupeKey; }
    public Long getId() { return id; }
    public String getRecipientStudentId() { return recipientStudentId; }
    public Category getCategory() { return category; }
    public String getSubject() { return subject; }
    public String getBody() { return body; }
    public String getLinkPath() { return linkPath; }
    public Status getStatus() { return status; }
    public void setStatus(Status status) { this.status = status; }
    public int getAttempts() { return attempts; }
    public void setAttempts(int attempts) { this.attempts = attempts; }
    public LocalDateTime getNextAttemptAt() { return nextAttemptAt; }
    public void setNextAttemptAt(LocalDateTime nextAttemptAt) { this.nextAttemptAt = nextAttemptAt; }
    public LocalDateTime getSentAt() { return sentAt; }
    public void setSentAt(LocalDateTime sentAt) { this.sentAt = sentAt; }
    public LocalDateTime getCreatedAt() { return createdAt; }
}
