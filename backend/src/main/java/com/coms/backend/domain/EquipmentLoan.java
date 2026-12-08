package com.coms.backend.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

import java.time.LocalDate;
import java.time.LocalDateTime;

/** One member's request to borrow one unit of an {@link Equipment} from start to due date. */
@Entity
@Table(name = "equipment_loans")
public class EquipmentLoan {
    public enum Status { REQUESTED, APPROVED, REJECTED, RETURNED, CANCELLED }

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "equipment_id", nullable = false)
    private Long equipmentId;

    /** Null once the borrower's account is gone while the unit is still out. */
    @Column(name = "member_id")
    private Long memberId;

    @Column(name = "start_date", nullable = false)
    private LocalDate startDate;

    @Column(name = "due_date", nullable = false)
    private LocalDate dueDate;

    @Column(nullable = false, length = 200)
    private String note = "";

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 12)
    private Status status = Status.REQUESTED;

    @Column(name = "requested_at", nullable = false)
    private LocalDateTime requestedAt;

    @Column(name = "decided_at")
    private LocalDateTime decidedAt;

    @Column(name = "returned_at")
    private LocalDateTime returnedAt;

    @Column(name = "closed_at")
    private LocalDateTime closedAt;

    @Column(name = "overdue_notified_on")
    private LocalDate overdueNotifiedOn;

    protected EquipmentLoan() {}

    public EquipmentLoan(Long equipmentId, Long memberId, LocalDate startDate, LocalDate dueDate, String note, LocalDateTime requestedAt) {
        this.equipmentId = equipmentId;
        this.memberId = memberId;
        this.startDate = startDate;
        this.dueDate = dueDate;
        this.note = note;
        this.requestedAt = requestedAt;
    }

    public Long getId() { return id; }
    public Long getEquipmentId() { return equipmentId; }
    public Long getMemberId() { return memberId; }
    public LocalDate getStartDate() { return startDate; }
    public LocalDate getDueDate() { return dueDate; }
    public String getNote() { return note; }
    public Status getStatus() { return status; }
    public void setStatus(Status status) { this.status = status; }
    public LocalDateTime getRequestedAt() { return requestedAt; }
    public LocalDateTime getDecidedAt() { return decidedAt; }
    public void setDecidedAt(LocalDateTime decidedAt) { this.decidedAt = decidedAt; }
    public LocalDateTime getReturnedAt() { return returnedAt; }
    public void setReturnedAt(LocalDateTime returnedAt) { this.returnedAt = returnedAt; }
    public LocalDateTime getClosedAt() { return closedAt; }
    public void setClosedAt(LocalDateTime closedAt) { this.closedAt = closedAt; }
    public LocalDate getOverdueNotifiedOn() { return overdueNotifiedOn; }
    public void setOverdueNotifiedOn(LocalDate overdueNotifiedOn) { this.overdueNotifiedOn = overdueNotifiedOn; }
}
