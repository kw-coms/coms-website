package com.coms.backend.service;

import com.coms.backend.domain.CommunityComment;
import com.coms.backend.domain.CommunityPost;
import com.coms.backend.domain.Member;
import com.coms.backend.domain.Notice;
import com.coms.backend.domain.NotificationEmail;
import com.coms.backend.domain.NotificationEmail.Category;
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

import static org.assertj.core.api.Assertions.assertThat;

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
                null, null, null, true, null, null));

        notificationService.notifyNoticeCreated(notice("총회 안내"));
        notificationService.notifyPostComment(post(), comment());

        assertThat(notifications.findTop30ByRecipientStudentIdOrderByCreatedAtDesc(AUTHOR)).isEmpty();
        assertThat(outbox.findAll()).filteredOn(row -> row.getRecipientStudentId().equals(AUTHOR))
                .extracting(NotificationEmail::getCategory)
                .containsExactlyInAnyOrder(Category.NOTICE, Category.COMMENT_ON_POST);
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
