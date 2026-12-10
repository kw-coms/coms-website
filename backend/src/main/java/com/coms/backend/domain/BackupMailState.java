package com.coms.backend.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

import java.time.LocalDate;
import java.time.LocalDateTime;

/** Single row (id = 1): what the off-server backup mail last handled. */
@Entity
@Table(name = "backup_mail_state")
public class BackupMailState {

    public static final int SINGLETON_ID = 1;

    @Id
    private Integer id = SINGLETON_ID;

    @Column(length = 255)
    private String lastSentFile;

    private LocalDateTime lastSentAt;

    /** Last dump too large to attach, for which only a notice was mailed (not a delivered backup). */
    @Column(length = 255)
    private String lastNoticeFile;

    private LocalDate lastStaleNoticeDate;

    @Column(nullable = false)
    private LocalDateTime createdAt;

    protected BackupMailState() {}

    public BackupMailState(LocalDateTime createdAt) {
        this.createdAt = createdAt;
    }

    public String getLastSentFile() { return lastSentFile; }
    public String getLastNoticeFile() { return lastNoticeFile; }
    public LocalDateTime getLastSentAt() { return lastSentAt; }
    public LocalDate getLastStaleNoticeDate() { return lastStaleNoticeDate; }
    public LocalDateTime getCreatedAt() { return createdAt; }

    public void markSent(String file, LocalDateTime at) {
        this.lastSentFile = file;
        this.lastSentAt = at;
    }

    public void markNotice(String file) { this.lastNoticeFile = file; }

    public void markStaleNotice(LocalDate day) { this.lastStaleNoticeDate = day; }
}
