package com.coms.backend.domain;

import jakarta.persistence.*;
import java.time.LocalDate;
import java.time.LocalDateTime;

// Only changed columns are written, so a period edit never writes an old last_reminded_on back.
@org.hibernate.annotations.DynamicUpdate
@Entity
@Table(name = "dues_periods")
public class DuesPeriod {
    @Id @GeneratedValue(strategy = GenerationType.IDENTITY) private Long id;
    @Column(nullable = false, length = 80) private String name;
    @Column(nullable = false) private int amount;
    @Column(name = "due_date", nullable = false) private LocalDate dueDate;
    @Column(name = "guide_text", length = 1000) private String guideText;
    @Column(name = "last_reminded_on") private LocalDate lastRemindedOn;
    @Column(name = "created_at", nullable = false) private LocalDateTime createdAt;
    @Column(name = "updated_at", nullable = false) private LocalDateTime updatedAt;
    public Long getId() { return id; }
    public String getName() { return name; }
    public void setName(String value) { name = value; }
    public int getAmount() { return amount; }
    public void setAmount(int value) { amount = value; }
    public LocalDate getDueDate() { return dueDate; }
    public void setDueDate(LocalDate value) { dueDate = value; }
    public String getGuideText() { return guideText; }
    public void setGuideText(String value) { guideText = value; }
    public LocalDate getLastRemindedOn() { return lastRemindedOn; }
    public void setLastRemindedOn(LocalDate value) { lastRemindedOn = value; }
    public LocalDateTime getCreatedAt() { return createdAt; }
    public void setCreatedAt(LocalDateTime value) { createdAt = value; }
    public LocalDateTime getUpdatedAt() { return updatedAt; }
    public void setUpdatedAt(LocalDateTime value) { updatedAt = value; }
}
