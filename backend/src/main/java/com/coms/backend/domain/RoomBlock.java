package com.coms.backend.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

import java.time.LocalDateTime;

/** A stretch of time the club room cannot be booked (a regular meeting, maintenance). */
@Entity
@Table(name = "room_blocks")
public class RoomBlock {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "start_at", nullable = false)
    private LocalDateTime startAt;

    @Column(name = "end_at", nullable = false)
    private LocalDateTime endAt;

    @Column(nullable = false, length = 100)
    private String reason = "";

    @Column(name = "created_by_name", nullable = false, length = 100)
    private String createdByName = "";

    @Column(name = "created_at", nullable = false)
    private LocalDateTime createdAt;

    protected RoomBlock() {}

    public RoomBlock(LocalDateTime startAt, LocalDateTime endAt, String reason, String createdByName, LocalDateTime createdAt) {
        this.startAt = startAt;
        this.endAt = endAt;
        this.reason = reason;
        this.createdByName = createdByName;
        this.createdAt = createdAt;
    }

    public Long getId() { return id; }
    public LocalDateTime getStartAt() { return startAt; }
    public LocalDateTime getEndAt() { return endAt; }
    public String getReason() { return reason; }
}
