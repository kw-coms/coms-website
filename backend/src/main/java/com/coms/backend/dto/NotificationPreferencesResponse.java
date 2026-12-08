package com.coms.backend.dto;

import com.coms.backend.domain.NotificationEmail;
import com.coms.backend.domain.NotificationPreference;

public record NotificationPreferencesResponse(
        boolean commentOnPost,
        boolean replyOnComment,
        boolean noticeCreated,
        boolean externalInvite,
        boolean communityPostRestored,
        boolean communityPostDeleted,
        boolean recruitApplication,
        boolean emailNotice,
        boolean emailClubEvent,
        boolean emailEventReminder,
        boolean emailCommentOnPost,
        boolean emailReplyOnComment,
        boolean emailModeration,
        boolean emailWeeklyDigest
) {
    public static NotificationPreferencesResponse from(NotificationPreference preference) {
        return new NotificationPreferencesResponse(
                preference.isCommentOnPost(),
                preference.isReplyOnComment(),
                preference.isNoticeCreated(),
                preference.isExternalInvite(),
                preference.isCommunityPostRestored(),
                preference.isCommunityPostDeleted(),
                preference.isRecruitApplication(),
                preference.isEmailEnabled(NotificationEmail.Category.NOTICE),
                preference.isEmailEnabled(NotificationEmail.Category.CLUB_EVENT),
                preference.isEmailEnabled(NotificationEmail.Category.EVENT_REMINDER),
                preference.isEmailEnabled(NotificationEmail.Category.COMMENT_ON_POST),
                preference.isEmailEnabled(NotificationEmail.Category.REPLY_ON_COMMENT),
                preference.isEmailEnabled(NotificationEmail.Category.MODERATION),
                preference.isEmailEnabled(NotificationEmail.Category.WEEKLY_DIGEST)
        );
    }
}
