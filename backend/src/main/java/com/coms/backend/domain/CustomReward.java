package com.coms.backend.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

import java.time.LocalDateTime;

/** A badge or profile background an operator made for a contest or event; members get it only by a grant. */
@Entity
@Table(name = "custom_rewards")
public class CustomReward {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    /** BADGE or BACKGROUND. */
    @Column(nullable = false, length = 16)
    private String type;

    @Column(nullable = false, length = 40)
    private String name;

    @Column(nullable = false, length = 200)
    private String description = "";

    /** COMMON, RARE, EPIC or LEGENDARY. */
    @Column(nullable = false, length = 16)
    private String rarity;

    /** The built-in art the frontend draws when there is no uploaded image. */
    @Column(name = "art_key", nullable = false, length = 40)
    private String artKey;

    /** An uploaded, re-encoded image that replaces the built-in art, or null. */
    @Column(name = "image_name", length = 80)
    private String imageName;

    @Column(name = "created_by_student_id")
    private String createdByStudentId;

    @Column(name = "created_at", nullable = false)
    private LocalDateTime createdAt;

    public Long getId() { return id; }
    public String getType() { return type; }
    public void setType(String type) { this.type = type; }
    public String getName() { return name; }
    public void setName(String name) { this.name = name; }
    public String getDescription() { return description; }
    public void setDescription(String description) { this.description = description; }
    public String getRarity() { return rarity; }
    public void setRarity(String rarity) { this.rarity = rarity; }
    public String getArtKey() { return artKey; }
    public void setArtKey(String artKey) { this.artKey = artKey; }
    public String getImageName() { return imageName; }
    public void setImageName(String imageName) { this.imageName = imageName; }
    public String getCreatedByStudentId() { return createdByStudentId; }
    public void setCreatedByStudentId(String createdByStudentId) { this.createdByStudentId = createdByStudentId; }
    public LocalDateTime getCreatedAt() { return createdAt; }
    public void setCreatedAt(LocalDateTime createdAt) { this.createdAt = createdAt; }
}
