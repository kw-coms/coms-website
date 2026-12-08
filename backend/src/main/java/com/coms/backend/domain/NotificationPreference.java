package com.coms.backend.domain;

import jakarta.persistence.*;
import java.time.LocalDateTime;

@Entity
@Table(name = "notification_preferences")
public class NotificationPreference {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false, length = 50, unique = true)
    private String memberStudentId;

    @Column(nullable = false)
    private boolean commentOnPost = true;

    @Column(nullable = false)
    private boolean replyOnComment = true;

    @Column(nullable = false)
    private boolean noticeCreated = true;

    @Column(nullable = false)
    private boolean externalInvite = true;

    @Column(nullable = false)
    private boolean communityPostRestored = true;

    @Column(nullable = false)
    private boolean communityPostDeleted = true;

    @Column(nullable = false)
    private boolean recruitApplication = true;

    // Email channel, per category. Defaults mirror V143: notices and club schedule on,
    // comment/reply digests and moderation results off.
    @Column(nullable = false)
    private boolean emailNotice = true;

    @Column(nullable = false)
    private boolean emailClubEvent = true;

    @Column(nullable = false)
    private boolean emailEventReminder = true;

    @Column(nullable = false)
    private boolean emailCommentOnPost = false;

    @Column(nullable = false)
    private boolean emailReplyOnComment = false;

    @Column(nullable = false)
    private boolean emailModeration = false;

    // Opt-in: the weekly summary mail is off until the member turns it on.
    @Column(nullable = false)
    private boolean emailWeeklyDigest = false;

    @Column(nullable = false)
    private LocalDateTime createdAt = LocalDateTime.now();

    @Column(nullable = false)
    private LocalDateTime updatedAt = LocalDateTime.now();

    public NotificationPreference() {
    }

    public NotificationPreference(String memberStudentId) {
        this.memberStudentId = memberStudentId;
    }

    /** Returns whether notifications of the given category are enabled for this member. */
    public boolean isEnabled(Notification.Type type) {
        return switch (type) {
            case COMMENT_ON_POST -> commentOnPost;
            case REPLY_ON_COMMENT -> replyOnComment;
            case NOTICE_CREATED -> noticeCreated;
            case STUDY_ACTIVITY -> noticeCreated;
            case EXTERNAL_INVITE -> externalInvite;
            case COMMUNITY_POST_RESTORED -> communityPostRestored;
            case COMMUNITY_POST_DELETED -> communityPostDeleted;
            case RECRUIT_APPLICATION -> recruitApplication;
            // Moderation alert for 부회장+ recipients only — always on, no opt-out toggle.
            case COMMUNITY_REPORT -> true;
            // 회장에게만 가는 가입 확인 알림. 끌 수 없다.
            case SIGNUP_WITHOUT_ROSTER_EMAIL -> true;
            // 회비 안내는 운영진이 직접 보내는 안내라 끌 수 없다.
            case DUES_REMINDER -> true;
        };
    }

    public boolean isEmailEnabled(NotificationEmail.Category category) {
        return switch (category) {
            case NOTICE -> emailNotice;
            case CLUB_EVENT -> emailClubEvent;
            case EVENT_REMINDER -> emailEventReminder;
            case COMMENT_ON_POST -> emailCommentOnPost;
            case REPLY_ON_COMMENT -> emailReplyOnComment;
            case MODERATION -> emailModeration;
            case WEEKLY_DIGEST -> emailWeeklyDigest;
        };
    }

    public void setEmailEnabled(NotificationEmail.Category category, boolean enabled) {
        switch (category) {
            case NOTICE -> emailNotice = enabled;
            case CLUB_EVENT -> emailClubEvent = enabled;
            case EVENT_REMINDER -> emailEventReminder = enabled;
            case COMMENT_ON_POST -> emailCommentOnPost = enabled;
            case REPLY_ON_COMMENT -> emailReplyOnComment = enabled;
            case MODERATION -> emailModeration = enabled;
            case WEEKLY_DIGEST -> emailWeeklyDigest = enabled;
        }
    }

    public Long getId() { return id; }
    public String getMemberStudentId() { return memberStudentId; }
    public void setMemberStudentId(String memberStudentId) { this.memberStudentId = memberStudentId; }
    public boolean isCommentOnPost() { return commentOnPost; }
    public void setCommentOnPost(boolean commentOnPost) { this.commentOnPost = commentOnPost; }
    public boolean isReplyOnComment() { return replyOnComment; }
    public void setReplyOnComment(boolean replyOnComment) { this.replyOnComment = replyOnComment; }
    public boolean isNoticeCreated() { return noticeCreated; }
    public void setNoticeCreated(boolean noticeCreated) { this.noticeCreated = noticeCreated; }
    public boolean isExternalInvite() { return externalInvite; }
    public void setExternalInvite(boolean externalInvite) { this.externalInvite = externalInvite; }
    public boolean isCommunityPostRestored() { return communityPostRestored; }
    public void setCommunityPostRestored(boolean communityPostRestored) { this.communityPostRestored = communityPostRestored; }
    public boolean isCommunityPostDeleted() { return communityPostDeleted; }
    public void setCommunityPostDeleted(boolean communityPostDeleted) { this.communityPostDeleted = communityPostDeleted; }
    public boolean isRecruitApplication() { return recruitApplication; }
    public void setRecruitApplication(boolean recruitApplication) { this.recruitApplication = recruitApplication; }
    public LocalDateTime getCreatedAt() { return createdAt; }
    public LocalDateTime getUpdatedAt() { return updatedAt; }
    public void touch() { this.updatedAt = LocalDateTime.now(); }
}
