package com.coms.backend.service;

import com.coms.backend.domain.CommunityPost;
import com.coms.backend.domain.DeletedCommunityPost;
import com.coms.backend.domain.Member;
import com.coms.backend.domain.Notification;
import com.coms.backend.domain.NotificationPreference;
import com.coms.backend.repository.*;
import com.coms.backend.webpush.WebPushSender;
import org.junit.jupiter.api.Test;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneId;
import java.util.Optional;
import java.util.concurrent.RejectedExecutionException;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/** Standard web push follows every category the in-app and email channels already cover. */
class NotificationWebPushDispatchTest {

    private final NotificationRepository notifications = mock(NotificationRepository.class);
    private final NotificationPreferenceRepository preferences = mock(NotificationPreferenceRepository.class);
    private final MemberRepository members = mock(MemberRepository.class);
    private final PushNotificationSender nativePush = mock(PushNotificationSender.class);
    private final WebPushSender webPush = mock(WebPushSender.class);
    private final NotificationService service = new NotificationService(notifications, preferences, members,
            mock(EligibleMemberRepository.class), mock(EmailVerificationSender.class), nativePush, "example.test",
            Runnable::run, mock(PermissionService.class),
            Clock.fixed(Instant.parse("2026-11-30T15:30:00Z"), ZoneId.of("Asia/Seoul")),
            mock(NotificationEmailService.class));

    NotificationWebPushDispatchTest() {
        Member author = mock(Member.class);
        when(author.getId()).thenReturn(42L);
        when(members.findByStudentId("author")).thenReturn(Optional.of(author));
        service.setWebPushSender(webPush);
        service.setWebPushExecutor(Runnable::run);
    }

    private static CommunityPost post() {
        CommunityPost post = new CommunityPost();
        post.setAuthorStudentId("author");
        post.setTitle("제목");
        return post;
    }

    @Test
    void aRestoredPostReachesWebPushWithTheAuthorsPrimaryKey() {
        service.notifyPostRestored(post(), "admin", "관리자");

        verify(webPush).sendToMember(eq(42L), any(), any(), any());
    }

    @Test
    void aDeletedPostReachesWebPushWithTheAuthorsPrimaryKey() {
        DeletedCommunityPost snapshot = new DeletedCommunityPost();
        snapshot.setAuthorStudentId("author");
        snapshot.setTitle("제목");

        service.notifyPostDeleted(snapshot, "admin", "관리자");

        verify(webPush).sendToMember(eq(42L), any(), any(), any());
    }

    @Test
    void theModerationPreferenceAndTheActorRuleStillApply() {
        NotificationPreference off = new NotificationPreference("author");
        off.setCommunityPostRestored(false);
        off.setCommunityPostDeleted(false);
        when(preferences.findByMemberStudentId("author")).thenReturn(Optional.of(off));
        DeletedCommunityPost snapshot = new DeletedCommunityPost();
        snapshot.setAuthorStudentId("author");
        snapshot.setTitle("제목");

        service.notifyPostRestored(post(), "admin", "관리자");
        service.notifyPostDeleted(snapshot, "admin", "관리자");
        when(preferences.findByMemberStudentId("author")).thenReturn(Optional.empty());
        service.notifyPostRestored(post(), "author", "작성자");

        verify(webPush, never()).sendToMember(any(), any(), any(), any());
    }

    @Test
    void aFullNativeQueueDoesNotStopWebPushBecauseTheyHaveSeparateQueues() {
        NotificationService saturated = new NotificationService(notifications, preferences, members,
                mock(EligibleMemberRepository.class), mock(EmailVerificationSender.class), nativePush, "example.test",
                task -> { throw new RejectedExecutionException("native queue full"); }, mock(PermissionService.class),
                Clock.fixed(Instant.parse("2026-11-30T15:30:00Z"), ZoneId.of("Asia/Seoul")),
                mock(NotificationEmailService.class));
        saturated.setWebPushSender(webPush);
        saturated.setWebPushExecutor(Runnable::run);

        saturated.notifyPostRestored(post(), "admin", "관리자");

        verify(webPush).sendToMember(eq(42L), any(), any(), any());
    }

    @Test
    void aRejectedWebPushJobIsDroppedWithoutBreakingTheNotification() {
        service.setWebPushExecutor(task -> { throw new RejectedExecutionException("web push queue full"); });

        service.notifyPostRestored(post(), "admin", "관리자");

        verify(webPush, never()).sendToMember(any(), any(), any(), any());
        verify(notifications).save(any(Notification.class));
    }
}
