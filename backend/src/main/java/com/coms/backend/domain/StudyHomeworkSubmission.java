package com.coms.backend.domain;

import jakarta.persistence.*;
import java.time.LocalDateTime;

/** One member's "done" on a round's homework. Only that member and the group's current leader may read the note. */
@Entity
@Table(name = "study_homework_submissions", uniqueConstraints = @UniqueConstraint(name = "uk_study_homework_submission", columnNames = {"session_id", "student_id"}))
public class StudyHomeworkSubmission {
    @Id @GeneratedValue(strategy = GenerationType.IDENTITY) private Long id;
    @Column(name = "session_id", nullable = false) private Long sessionId;
    @Column(name = "student_id", nullable = false, length = 50) private String studentId;
    @Column(length = 1000) private String note;
    @Column(name = "done_at", nullable = false) private LocalDateTime doneAt;

    protected StudyHomeworkSubmission() {}
    public StudyHomeworkSubmission(Long sessionId, String studentId, LocalDateTime doneAt) {
        this.sessionId = sessionId;
        this.studentId = studentId;
        this.doneAt = doneAt;
    }
    public Long getSessionId() { return sessionId; }
    public String getStudentId() { return studentId; }
    public String getNote() { return note; }
    public void setNote(String value) { note = value; }
    public LocalDateTime getDoneAt() { return doneAt; }
    public boolean isLate(LocalDateTime dueAt) { return dueAt != null && doneAt.isAfter(dueAt); }
}
