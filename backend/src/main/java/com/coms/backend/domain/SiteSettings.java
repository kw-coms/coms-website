package com.coms.backend.domain;

import jakarta.persistence.*;
import org.hibernate.annotations.DynamicUpdate;

import java.time.LocalDateTime;

@Entity
@DynamicUpdate // 문구·동아리방·회칙을 따로 저장하므로, 바꾼 칸만 써서 동시에 저장한 다른 칸을 되돌리지 않는다.
@Table(name = "site_settings")
public class SiteSettings {
    @Id
    private Long id = 1L;

    @Column(name = "semester_label", nullable = false, length = 120)
    private String semesterLabel;

    @Column(name = "recruitment_status", nullable = false, length = 120)
    private String recruitmentStatus;

    @Column(name = "recruitment_period", nullable = false, length = 240)
    private String recruitmentPeriod;

    @Column(name = "recruit_cohort", nullable = false, length = 80, columnDefinition = "VARCHAR(80) NOT NULL DEFAULT '60기'")
    private String recruitCohort = "60기";

    @Column(name = "recruit_fee", nullable = false, length = 80, columnDefinition = "VARCHAR(80) NOT NULL DEFAULT '2만원'")
    private String recruitFee = "2만원";

    @Column(name = "recruit_room", nullable = false, length = 120, columnDefinition = "VARCHAR(120) NOT NULL DEFAULT '복지관 403호'")
    private String recruitRoom = "복지관 403호";

    @Column(name = "recruit_headline", nullable = false, length = 120, columnDefinition = "VARCHAR(120) NOT NULL DEFAULT '지금 60기 상시 모집 중'")
    private String recruitHeadline = "지금 60기 상시 모집 중";

    @Column(name = "home_hero_title", nullable = false, length = 120)
    private String homeHeroTitle;

    @Column(name = "home_hero_copy", nullable = false, length = 500)
    private String homeHeroCopy;

    @Column(name = "contact_links_json", nullable = false, columnDefinition = "TEXT")
    private String contactLinksJson;

    // 동아리방 출입 비밀번호 — NEVER exposed through the public site-settings
    // response; read via the member-gated /api/club-room endpoint only.
    // columnDefinition carries the DEFAULT so hibernate-generated test schemas
    // accept inserts that omit the column (mirrors V82).
    @Column(name = "club_room_code", nullable = false, length = 60, columnDefinition = "VARCHAR(60) NOT NULL DEFAULT ''")
    private String clubRoomCode = "";

    @Column(name = "ask_inbox_email", nullable = false, length = 254,
            columnDefinition = "VARCHAR(254) NOT NULL DEFAULT ''")
    private String askInboxEmail = "";

    // 회지 부록에 싣는 회칙 본문. 공개·임원용 site-settings 응답에는 넣지 않는다(/api/admin/club-appendix, 회장 전용).
    @Column(name = "club_bylaws", columnDefinition = "TEXT")
    private String clubBylaws;

    @Column(name = "created_at", nullable = false)
    private LocalDateTime createdAt = LocalDateTime.now();

    @Column(name = "updated_at", nullable = false)
    private LocalDateTime updatedAt = LocalDateTime.now();

    @PrePersist
    void onCreate() {
        LocalDateTime now = LocalDateTime.now();
        if (createdAt == null) createdAt = now;
        if (updatedAt == null) updatedAt = now;
    }

    @PreUpdate
    void onUpdate() {
        updatedAt = LocalDateTime.now();
    }

    public Long getId() { return id; }
    public void setId(Long id) { this.id = id; }
    public String getSemesterLabel() { return semesterLabel; }
    public void setSemesterLabel(String semesterLabel) { this.semesterLabel = semesterLabel; }
    public String getRecruitmentStatus() { return recruitmentStatus; }
    public void setRecruitmentStatus(String recruitmentStatus) { this.recruitmentStatus = recruitmentStatus; }
    public String getRecruitmentPeriod() { return recruitmentPeriod; }
    public void setRecruitmentPeriod(String recruitmentPeriod) { this.recruitmentPeriod = recruitmentPeriod; }
    public String getRecruitCohort() { return recruitCohort; }
    public void setRecruitCohort(String recruitCohort) { this.recruitCohort = recruitCohort; }
    public String getRecruitFee() { return recruitFee; }
    public void setRecruitFee(String recruitFee) { this.recruitFee = recruitFee; }
    public String getRecruitRoom() { return recruitRoom; }
    public void setRecruitRoom(String recruitRoom) { this.recruitRoom = recruitRoom; }
    public String getRecruitHeadline() { return recruitHeadline; }
    public void setRecruitHeadline(String recruitHeadline) { this.recruitHeadline = recruitHeadline; }
    public String getHomeHeroTitle() { return homeHeroTitle; }
    public void setHomeHeroTitle(String homeHeroTitle) { this.homeHeroTitle = homeHeroTitle; }
    public String getHomeHeroCopy() { return homeHeroCopy; }
    public void setHomeHeroCopy(String homeHeroCopy) { this.homeHeroCopy = homeHeroCopy; }
    public String getContactLinksJson() { return contactLinksJson; }
    public String getClubRoomCode() { return clubRoomCode == null ? "" : clubRoomCode; }
    public void setClubRoomCode(String clubRoomCode) { this.clubRoomCode = clubRoomCode == null ? "" : clubRoomCode; }
    public String getAskInboxEmail() { return askInboxEmail == null ? "" : askInboxEmail; }
    public void setAskInboxEmail(String askInboxEmail) { this.askInboxEmail = askInboxEmail == null ? "" : askInboxEmail; }
    public void setContactLinksJson(String contactLinksJson) { this.contactLinksJson = contactLinksJson; }
    public String getClubBylaws() { return clubBylaws == null ? "" : clubBylaws; }
    public void setClubBylaws(String clubBylaws) { this.clubBylaws = clubBylaws; }
    public LocalDateTime getCreatedAt() { return createdAt; }
    public LocalDateTime getUpdatedAt() { return updatedAt; }
}
