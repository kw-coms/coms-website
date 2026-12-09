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

/** Mapped so the schema generator and `validate` know the table; all reads and writes go through ContentRatingService (JdbcClient). */
@Entity
@Table(name = "content_ratings", uniqueConstraints = @UniqueConstraint(name = "uk_content_ratings_member_target",
        columnNames = {"student_id", "target_kind", "target_id"}))
public class ContentRating {
    @Id @GeneratedValue(strategy = GenerationType.IDENTITY) private Long id;
    @Column(name = "student_id", nullable = false, length = 255) private String studentId;
    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "student_id", referencedColumnName = "student_id", insertable = false, updatable = false, nullable = false)
    @OnDelete(action = OnDeleteAction.CASCADE)
    private Member member;
    @Column(name = "target_kind", nullable = false, length = 20) private String targetKind;
    @Column(name = "target_id", nullable = false, length = 80) private String targetId;
    @Column(name = "score", nullable = false) private Short score;
    @Column(name = "created_at", nullable = false) private LocalDateTime createdAt = LocalDateTime.now();
    @Column(name = "updated_at", nullable = false) private LocalDateTime updatedAt = LocalDateTime.now();

    public Long getId() { return id; }
    public String getStudentId() { return studentId; }
    public String getTargetKind() { return targetKind; }
    public String getTargetId() { return targetId; }
    public Short getScore() { return score; }
}
