package com.coms.backend.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

import java.time.LocalDateTime;

/**
 * A member's request to use the club room from {@code startAt} to {@code endAt} (half-open, 30-minute grid). It holds its
 * slot while REQUESTED and is booked once an officer APPROVES it; the other states free the slot.
 */
@Entity
@Table(name = "room_bookings")
public class RoomBooking {
    public enum Status {
        REQUESTED, APPROVED, REJECTED, CANCELLED, EXPIRED;

        /** The states that hold the slot. */
        public static final java.util.List<Status> ACTIVE = java.util.List.of(REQUESTED, APPROVED);
    }

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "member_id", nullable = false)
    private Long memberId;

    @Column(name = "start_at", nullable = false)
    private LocalDateTime startAt;

    @Column(name = "end_at", nullable = false)
    private LocalDateTime endAt;

    @Column(nullable = false, length = 60)
    private String purpose = "";

    @Column(name = "created_at", nullable = false)
    private LocalDateTime createdAt;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 12)
    private Status status = Status.REQUESTED;

    @Column(name = "decided_by")
    private Long decidedBy;

    @Column(name = "decided_at")
    private LocalDateTime decidedAt;

    @Column(name = "reject_reason", length = 200)
    private String rejectReason;

    protected RoomBooking() {}

    public RoomBooking(Long memberId, LocalDateTime startAt, LocalDateTime endAt, String purpose, LocalDateTime createdAt) {
        this.memberId = memberId;
        this.startAt = startAt;
        this.endAt = endAt;
        this.purpose = purpose;
        this.createdAt = createdAt;
    }

    public Long getId() { return id; }
    public Long getMemberId() { return memberId; }
    public LocalDateTime getStartAt() { return startAt; }
    public LocalDateTime getEndAt() { return endAt; }
    public String getPurpose() { return purpose; }
    public LocalDateTime getCreatedAt() { return createdAt; }
    public Status getStatus() { return status; }
    public String getRejectReason() { return rejectReason; }

    public void setStatus(Status status) { this.status = status; }

    /** Records an officer's decision (approve or reject). */
    public void decide(Status status, Long officerId, LocalDateTime at, String reason) {
        this.status = status;
        this.decidedBy = officerId;
        this.decidedAt = at;
        this.rejectReason = reason;
    }
}
