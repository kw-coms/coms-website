package com.coms.backend.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import jakarta.persistence.UniqueConstraint;

import java.time.LocalDateTime;

/** What the staff write about one 기수: the numbers on the archive page are computed, only these fields are stored. */
@Entity
@Table(name = "club_cohorts", uniqueConstraints = @UniqueConstraint(name = "uk_club_cohorts_generation", columnNames = "generation"))
public class ClubCohort {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false, length = 10)
    private String generation;

    /** Calendar year the 기수 was active; lets events, albums and awards of that year be listed. */
    @Column(name = "active_year")
    private Integer year;

    @Column(length = 500)
    private String summary;

    @Column(name = "cover_name", length = 80)
    private String coverName;

    @Column(name = "cover_thumb_name", length = 80)
    private String coverThumbName;

    @Column(name = "updated_at", nullable = false)
    private LocalDateTime updatedAt = LocalDateTime.now();

    public Long getId() { return id; }
    public String getGeneration() { return generation; }
    public void setGeneration(String generation) { this.generation = generation; }
    public Integer getYear() { return year; }
    public void setYear(Integer year) { this.year = year; }
    public String getSummary() { return summary; }
    public void setSummary(String summary) { this.summary = summary; }
    public String getCoverName() { return coverName; }
    public void setCoverName(String coverName) { this.coverName = coverName; }
    public String getCoverThumbName() { return coverThumbName; }
    public void setCoverThumbName(String coverThumbName) { this.coverThumbName = coverThumbName; }
    public LocalDateTime getUpdatedAt() { return updatedAt; }
    public void touch() { this.updatedAt = LocalDateTime.now(); }
}
