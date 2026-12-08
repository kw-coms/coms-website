package com.coms.backend.service;

import com.coms.backend.domain.CommunityComment;
import com.coms.backend.domain.CommunityPost;
import com.coms.backend.domain.Member;
import com.coms.backend.domain.Notice;
import com.coms.backend.domain.NotificationEmail;
import com.coms.backend.domain.NotificationEmail.Category;
import com.coms.backend.dto.NoticeRequest;
import com.coms.backend.dto.NotificationPreferencesRequest;
import com.coms.backend.repository.MemberRepository;
import com.coms.backend.repository.NotificationEmailRepository;
import com.coms.backend.repository.NotificationPreferenceRepository;
import com.coms.backend.repository.NotificationRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.transaction.support.TransactionTemplate;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * The email channel switched on, through the real Spring wiring: where notifications are created,
 * rows land in the outbox. The scheduled drain is pushed out of the way so rows stay PENDING.
 */
@SpringBootTest(properties = {
        "jwt.secret=test-secret-key-with-at-least-32-chars",
        "spring.datasource.url=jdbc:h2:mem:notification-email-wiring-test;MODE=PostgreSQL;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1",
        "mail.enabled=true",
        "notification.email.enabled=true",
        "notification.email.drain-delay-ms=3600000"
})
class NotificationEmailWiringTest {

    private static final String AUTHOR = "2026770001";
    private static final String COMMENTER = "2026770002";

    @Autowired NotificationService notificationService;
    @Autowired NotificationRepository notifications;
    @Autowired NotificationPreferenceRepository preferences;
    @Autowired NotificationEmailRepository outbox;
    @Autowired MemberRepository members;
    @Autowired NoticeService noticeService;
    @Autowired AdminService adminService;
    @Autowired TransactionTemplate transactionTemplate;
    @MockitoBean JavaMailSender mailSender;

    @BeforeEach
    void setUp() {
        outbox.deleteAll();
        notifications.deleteAll();
        preferences.deleteAll();
        members.deleteAll();
        member(AUTHOR);
        member(COMMENTER);
    }

    @Test
    void emailFollowsItsOwnPreferenceEvenWithInAppNotificationsOff() {
        notificationService.updatePreferences(AUTHOR, new NotificationPreferencesRequest(
                false, true, false, true, true, true, true,
                null, null, null, true, null, null, null));

        notificationService.notifyNoticeCreated(notice("총회 안내"));
        notificationService.notifyPostComment(post(), comment());

        assertThat(notifications.findTop30ByRecipientStudentIdOrderByCreatedAtDesc(AUTHOR)).isEmpty();
        assertThat(outbox.findAll()).filteredOn(row -> row.getRecipientStudentId().equals(AUTHOR))
                .extracting(NotificationEmail::getCategory)
                .containsExactlyInAnyOrder(Category.NOTICE, Category.COMMENT_ON_POST);
    }

    @Test
    void rolledBackCommentLeavesNoQueuedMail() {
        commentEmailOn();

        assertThatThrownBy(() -> transactionTemplate.executeWithoutResult(status -> {
            notificationService.notifyPostComment(post(), comment());
            throw new IllegalStateException("comment save failed");
        })).isInstanceOf(IllegalStateException.class);
        assertThat(outbox.findAll()).isEmpty();

        transactionTemplate.executeWithoutResult(status -> {
            notificationService.notifyPostComment(post(), comment());
            // Queued after commit in a transaction of its own, so not even this one sees it yet.
            assertThat(outbox.findAll()).isEmpty();
        });
        assertThat(outbox.findAll()).singleElement().extracting(NotificationEmail::getCategory)
                .isEqualTo(Category.COMMENT_ON_POST);
    }

    @Test
    void creatingANoticeQueuesMailForVerifiedMembers() {
        Member admin = members.findByStudentId(COMMENTER).orElseThrow();
        admin.setRole(Member.Role.ADMIN);
        members.save(admin);

        noticeService.create(COMMENTER, new NoticeRequest("정기 총회", "본문", null, false, null));

        assertThat(outbox.findAll()).extracting(NotificationEmail::getRecipientStudentId)
                .containsExactlyInAnyOrder(AUTHOR, COMMENTER);
        assertThat(outbox.findAll()).allSatisfy(row -> {
            assertThat(row.getSubject()).isEqualTo("[KW COM's] 새 공지: 정기 총회");
            assertThat(row.getLinkPath()).startsWith("/notices/");
        });
    }

    @Test
    void deletingANoticeCancelsItsQueuedMailButNotOtherNotices() {
        Member admin = members.findByStudentId(COMMENTER).orElseThrow();
        admin.setRole(Member.Role.ADMIN);
        members.save(admin);
        noticeService.create(COMMENTER, new NoticeRequest("지울 공지", "본문", null, false, null));
        noticeService.create(COMMENTER, new NoticeRequest("남길 공지", "본문", null, false, null));
        String deletedPath = outbox.findAll().stream()
                .filter(row -> row.getSubject().endsWith("지울 공지")).findFirst().orElseThrow().getLinkPath();

        noticeService.delete(COMMENTER, Long.valueOf(deletedPath.substring("/notices/".length())));

        assertThat(outbox.findAll()).allSatisfy(row -> assertThat(row.getStatus()).isEqualTo(
                row.getLinkPath().equals(deletedPath) ? NotificationEmail.Status.SKIPPED : NotificationEmail.Status.PENDING));
        assertThat(outbox.findAll()).hasSize(4);
    }

    @Test
    void withdrawingDeletesTheMembersQueuedMail() {
        notificationService.notifyNoticeCreated(notice("탈퇴 전 공지"));
        assertThat(outbox.findAll()).hasSize(2);

        adminService.deleteByStudentId(AUTHOR);

        assertThat(outbox.findAll()).extracting(NotificationEmail::getRecipientStudentId).containsExactly(COMMENTER);
    }

    private void commentEmailOn() {
        notificationService.updatePreferences(AUTHOR, new NotificationPreferencesRequest(
                true, true, true, true, true, true, true,
                null, null, null, true, null, null, null));
    }

    private Notice notice(String title) {
        Notice notice = new Notice();
        notice.setTitle(title);
        return notice;
    }

    private CommunityPost post() {
        CommunityPost post = new CommunityPost();
        post.setAuthorStudentId(AUTHOR);
        return post;
    }

    private CommunityComment comment() {
        return new CommunityComment(null, COMMENTER, "댓글러", "댓글 내용", null, 0);
    }

    private void member(String studentId) {
        Member member = new Member();
        member.setStudentId(studentId);
        member.setName("회원" + studentId.substring(studentId.length() - 1));
        member.setEmail(studentId + "@example.com");
        member.setPassword("unused");
        member.setEmailVerified(true);
        members.save(member);
    }
}
