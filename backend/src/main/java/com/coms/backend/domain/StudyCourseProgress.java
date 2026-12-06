package com.coms.backend.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.FetchType;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.Table;
import jakarta.persistence.UniqueConstraint;
import org.hibernate.annotations.OnDelete;
import org.hibernate.annotations.OnDeleteAction;

import java.time.LocalDateTime;

@Entity
@Table(name = "study_course_progress", uniqueConstraints = @UniqueConstraint(name = "uk_study_course_completion",
        columnNames = {"student_id", "course_id", "item_type", "item_id"}))
public class StudyCourseProgress {
    @Id @GeneratedValue(strategy = GenerationType.IDENTITY) private Long id;
    @Column(name = "student_id", nullable = false, length = 255) private String studentId;
    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "student_id", referencedColumnName = "student_id", insertable = false, updatable = false, nullable = false)
    @OnDelete(action = OnDeleteAction.CASCADE)
    private Member member;
    @Column(name = "course_id", nullable = false, length = 30) private String courseId;
    @Column(name = "item_type", nullable = false, length = 20) private String itemType;
    @Column(name = "item_id", nullable = false, length = 80) private String itemId;
    @Column(name = "completed_at", nullable = false) private LocalDateTime completedAt = LocalDateTime.now();

    public Long getId() { return id; }
    public String getStudentId() { return studentId; }
    public String getCourseId() { return courseId; }
    public String getItemType() { return itemType; }
    public String getItemId() { return itemId; }
    public LocalDateTime getCompletedAt() { return completedAt; }
}
