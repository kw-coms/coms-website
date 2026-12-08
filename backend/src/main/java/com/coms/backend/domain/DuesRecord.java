package com.coms.backend.domain;

import jakarta.persistence.*;
import java.time.LocalDate;
import java.time.LocalDateTime;

@Entity
@Table(name = "dues_records", uniqueConstraints = @UniqueConstraint(name = "uk_dues_record", columnNames = {"period_id", "member_id"}))
public class DuesRecord {
    public enum Status { UNPAID, PAID, EXEMPT }
    @Id @GeneratedValue(strategy = GenerationType.IDENTITY) private Long id;
    @Column(name = "period_id", nullable = false) private Long periodId;
    @Column(name = "member_id", nullable = false) private Long memberId;
    @Enumerated(EnumType.STRING) @Column(nullable = false, length = 10) private Status status = Status.UNPAID;
    @Column(name = "paid_on") private LocalDate paidOn;
    @Column(length = 500) private String memo;
    @Column(name = "updated_at", nullable = false) private LocalDateTime updatedAt;
    public Long getId() { return id; }
    public Long getPeriodId() { return periodId; }
    public void setPeriodId(Long value) { periodId = value; }
    public Long getMemberId() { return memberId; }
    public void setMemberId(Long value) { memberId = value; }
    public Status getStatus() { return status; }
    public void setStatus(Status value) { status = value; }
    public LocalDate getPaidOn() { return paidOn; }
    public void setPaidOn(LocalDate value) { paidOn = value; }
    public String getMemo() { return memo; }
    public void setMemo(String value) { memo = value; }
    public LocalDateTime getUpdatedAt() { return updatedAt; }
    public void setUpdatedAt(LocalDateTime value) { updatedAt = value; }
}
