package com.coms.backend.dto;

/**
 * Every field is optional and a missing one leaves that preference as it is. A client sends only
 * what the member changed, so saving from a tab opened earlier cannot undo a change made since
 * (an unsubscribe link, another tab).
 */
public record NotificationPreferencesRequest(
        Boolean commentOnPost,
        Boolean replyOnComment,
        Boolean noticeCreated,
        Boolean externalInvite,
        Boolean communityPostRestored,
        Boolean communityPostDeleted,
        Boolean recruitApplication,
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
