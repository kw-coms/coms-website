package com.coms.backend.domain;

import jakarta.persistence.*;
import java.time.LocalDateTime;

@Entity
@Table(name = "eligible_members")
public class EligibleMember {
    // Store each unordered pair once, on the row with the smaller ID.
    @ElementCollection
    @CollectionTable(name = "roster_distinct_pairs", joinColumns = @JoinColumn(name = "lower_id"))
    @Column(name = "upper_id", nullable = false)
    private java.util.Set<Long> distinctPeers = new java.util.HashSet<>();

    public java.util.Set<Long> getDistinctPeers() { return distinctPeers; }

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(unique = true)
    private String studentId;

    @Column(nullable = false)
    private String name;

    @Column(name = "department", length = 100)
    private String department;

    private String phone;

    @Column(length = 255)
    private String email;

    private String generation;

    private Integer admissionYear;

    public enum AcademicStatus { AUTO, STUDENT, GRADUATE }

    @Enumerated(EnumType.STRING)
    @Column(name = "academic_status", nullable = false, length = 12)
    private AcademicStatus academicStatus = AcademicStatus.AUTO;

    public AcademicStatus getAcademicStatus() { return academicStatus; }
    public void setAcademicStatus(AcademicStatus value) {
        this.academicStatus = java.util.Objects.requireNonNull(value);
    }

    @Column(unique = true)
    private String verificationKey;

    @Column(columnDefinition = "TEXT")
    private String note;

    /** 회장단 이력 자유 서술. 예: "2018 회장, 2017 2학기 부회장". */
    @Column(name = "officer_history", length = 500)
    private String officerHistory;

    /**
     * 이 명부 행으로 가입할 때 부여할 등급. 리크루팅 합격 이관은 ASSOCIATE(준회원),
     * 관리자가 직접 등록한 행은 USER(회원). columnDefinition 이 DEFAULT 를 들고 있어야
     * hibernate 가 만든 스키마 위에 V87 을 재생해도 깨지지 않는다.
     */
    @Column(name = "initial_role", nullable = false, length = 20,
            columnDefinition = "VARCHAR(20) NOT NULL DEFAULT 'USER'")
    @Enumerated(EnumType.STRING)
    private Member.Role initialRole = Member.Role.USER;

    @Column(nullable = false)
    private LocalDateTime createdAt = LocalDateTime.now();

    @Column(nullable = false)
    private LocalDateTime updatedAt = LocalDateTime.now();

    @PreUpdate
    void touch() {
        updatedAt = LocalDateTime.now();
    }

    public Long getId() { return id; }
    public String getStudentId() { return studentId; }
    public void setStudentId(String studentId) { this.studentId = studentId; }
    public String getName() { return name; }
    public void setName(String name) { this.name = name; }
    public String getDepartment() { return department; }
    public void setDepartment(String department) { this.department = department; }
    public String getPhone() { return phone; }
    public void setPhone(String phone) { this.phone = phone; }
    public String getEmail() { return email; }
    public void setEmail(String email) { this.email = email; }
    public String getGeneration() { return generation; }
    public void setGeneration(String generation) { this.generation = generation; }
    public Integer getAdmissionYear() { return admissionYear; }
    public void setAdmissionYear(Integer admissionYear) { this.admissionYear = admissionYear; }
    public String getVerificationKey() { return verificationKey; }
    public void setVerificationKey(String verificationKey) { this.verificationKey = verificationKey; }
    public String getNote() { return note; }
    public void setNote(String note) { this.note = note; }
    public String getOfficerHistory() { return officerHistory; }
    public void setOfficerHistory(String officerHistory) { this.officerHistory = officerHistory; }
    public Member.Role getInitialRole() { return initialRole; }
    public void setInitialRole(Member.Role initialRole) { this.initialRole = initialRole; }
    public LocalDateTime getCreatedAt() { return createdAt; }
    public LocalDateTime getUpdatedAt() { return updatedAt; }
}
