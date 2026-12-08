package com.coms.backend.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

import java.time.LocalDateTime;

/** One stay in the club room: from the QR check-in until leaving, or until the stay times out. */
@Entity
@Table(name = "room_presence")
public class RoomPresence {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "student_id", nullable = false, length = 50)
    private String studentId;

    @Column(name = "checked_in_at", nullable = false)
    private LocalDateTime checkedInAt;

    @Column(name = "left_at")
    private LocalDateTime leftAt;

    protected RoomPresence() {}

    public RoomPresence(String studentId, LocalDateTime checkedInAt) {
        this.studentId = studentId;
        this.checkedInAt = checkedInAt;
    }

    public Long getId() { return id; }
    public String getStudentId() { return studentId; }
    public LocalDateTime getCheckedInAt() { return checkedInAt; }
    public void setCheckedInAt(LocalDateTime checkedInAt) { this.checkedInAt = checkedInAt; }
    public LocalDateTime getLeftAt() { return leftAt; }
    public void setLeftAt(LocalDateTime leftAt) { this.leftAt = leftAt; }
}
