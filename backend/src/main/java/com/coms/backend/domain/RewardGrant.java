package com.coms.backend.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Index;
import jakarta.persistence.Table;
import jakarta.persistence.UniqueConstraint;

import java.time.LocalDateTime;

/** One member holding one custom reward, with the operator's reason. */
@Entity
@Table(name = "reward_grants",
        uniqueConstraints = @UniqueConstraint(name = "uk_reward_grants_member", columnNames = {"reward_id", "student_id"}),
        indexes = @Index(name = "idx_reward_grants_student", columnList = "student_id"))
public class RewardGrant {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "reward_id", nullable = false)
    private Long rewardId;

    @Column(name = "student_id", nullable = false)
    private String studentId;

    @Column(nullable = false, length = 200)
    private String reason = "";

    @Column(name = "granted_by_student_id")
    private String grantedByStudentId;

    @Column(name = "granted_at", nullable = false)
    private LocalDateTime grantedAt;

    public Long getId() { return id; }
    public Long getRewardId() { return rewardId; }
    public void setRewardId(Long rewardId) { this.rewardId = rewardId; }
    public String getStudentId() { return studentId; }
    public void setStudentId(String studentId) { this.studentId = studentId; }
    public String getReason() { return reason; }
    public void setReason(String reason) { this.reason = reason; }
    public String getGrantedByStudentId() { return grantedByStudentId; }
    public void setGrantedByStudentId(String grantedByStudentId) { this.grantedByStudentId = grantedByStudentId; }
    public LocalDateTime getGrantedAt() { return grantedAt; }
    public void setGrantedAt(LocalDateTime grantedAt) { this.grantedAt = grantedAt; }
}
