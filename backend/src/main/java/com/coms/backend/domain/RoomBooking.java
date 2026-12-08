package com.coms.backend.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

import java.time.LocalDateTime;

/** A member's booking of the club room from {@code startAt} to {@code endAt} (half-open, 30-minute grid). */
@Entity
@Table(name = "room_bookings")
public class RoomBooking {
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
}
