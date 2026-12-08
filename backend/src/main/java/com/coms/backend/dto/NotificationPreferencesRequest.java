package com.coms.backend.dto;

import jakarta.validation.constraints.NotNull;

/**
 * The email fields are optional: a client built before the email channel omits them, and a
 * missing field leaves that email preference as it is instead of failing validation.
 */
public record NotificationPreferencesRequest(
        @NotNull Boolean commentOnPost,
        @NotNull Boolean replyOnComment,
        @NotNull Boolean noticeCreated,
        @NotNull Boolean externalInvite,
        @NotNull Boolean communityPostRestored,
        @NotNull Boolean communityPostDeleted,
        @NotNull Boolean recruitApplication,
        Boolean emailNotice,
        Boolean emailClubEvent,
        Boolean emailEventReminder,
        Boolean emailCommentOnPost,
        Boolean emailReplyOnComment,
        Boolean emailModeration,
        Boolean emailWeeklyDigest
) {
    /** In-app fields only, as sent by clients that predate the email channel. */
    public NotificationPreferencesRequest(Boolean commentOnPost, Boolean replyOnComment, Boolean noticeCreated,
                                          Boolean externalInvite, Boolean communityPostRestored,
                                          Boolean communityPostDeleted, Boolean recruitApplication) {
        this(commentOnPost, replyOnComment, noticeCreated, externalInvite, communityPostRestored,
                communityPostDeleted, recruitApplication, null, null, null, null, null, null, null);
    }
}
