package com.coms.backend.service;

import com.coms.backend.domain.BannedStudent;
import com.coms.backend.domain.ClubEvent;
import com.coms.backend.domain.Member;
import com.coms.backend.domain.NotificationEmail;
import com.coms.backend.domain.NotificationEmail.Category;
import com.coms.backend.domain.NotificationEmail.Status;
import com.coms.backend.domain.NotificationPreference;
import com.coms.backend.dto.EmailUnsubscribeResponse;
import com.coms.backend.dto.NotificationPreferencesResponse;
import com.coms.backend.repository.BannedStudentRepository;
import com.coms.backend.repository.ClubEventRepository;
import com.coms.backend.repository.MemberRepository;
import com.coms.backend.repository.NotificationEmailRepository;
import com.coms.backend.repository.NotificationPreferenceRepository;
import com.coms.backend.security.EmailUnsubscribeTokens;
import jakarta.mail.Message;
import jakarta.mail.Session;
import jakarta.mail.internet.MimeMessage;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.AdditionalAnswers;
import org.mockito.ArgumentCaptor;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.dao.DataAccessResourceFailureException;
import org.springframework.mail.MailSendException;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.transaction.PlatformTransactionManager;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.util.List;
import java.util.Optional;
import java.util.Properties;
import java.util.Set;
import java.util.concurrent.atomic.AtomicReference;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.doReturn;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * The email channel against the real outbox queries (H2). The service under test is built by hand
 * so each scenario can pin the clock (KST) and swap the mail sender for a mock.
 */
@SpringBootTest(properties = {
        "jwt.secret=test-secret-key-with-at-least-32-chars",
        "spring.datasource.url=jdbc:h2:mem:notification-email-test;MODE=PostgreSQL;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1",
        "mail.enabled=false"
})
class NotificationEmailServiceTest {

    private static final ZoneId KST = ZoneId.of("Asia/Seoul");
    private static final LocalDateTime MORNING = LocalDateTime.of(2026, 12, 7, 10, 0);

    @Autowired NotificationEmailRepository outbox;
    @Autowired NotificationPreferenceRepository preferences;
    @Autowired MemberRepository members;
    @Autowired ClubEventRepository clubEvents;
    @Autowired BannedStudentRepository bannedStudents;
    @Autowired PlatformTransactionManager transactionManager;
    @Autowired NotificationService notificationService;

    private final JavaMailSender mailSender = mock(JavaMailSender.class);

    @BeforeEach
    void setUp() {
        outbox.deleteAll();
        preferences.deleteAll();
        members.deleteAll();
        bannedStudents.deleteAll();
        when(mailSender.createMimeMessage()).thenAnswer(ignored -> new MimeMessage(Session.getInstance(new Properties())));
    }

    @Test
    void defaultsTurnOnNoticesAndScheduleAndLeaveCommentsRepliesAndModerationOff() {
        NotificationPreferencesResponse prefs = notificationService.getPreferences("2026990001");

        assertThat(prefs.emailNotice()).isTrue();
        assertThat(prefs.emailClubEvent()).isTrue();
        assertThat(prefs.emailEventReminder()).isTrue();
        assertThat(prefs.emailCommentOnPost()).isFalse();
        assertThat(prefs.emailReplyOnComment()).isFalse();
        assertThat(prefs.emailModeration()).isFalse();
    }

    @Test
    void enqueuesOnlyForVerifiedMembersWithTheCategoryOn() {
        member("2026990001", true);
        member("2026990002", false);
        member("2026990003", true);
        NotificationPreference optedOut = new NotificationPreference("2026990003");
        optedOut.setEmailEnabled(Category.NOTICE, false);
        preferences.save(optedOut);
        List<String> everyone = List.of("2026990001", "2026990002", "2026990003");

        service(MORNING, 300).enqueue(everyone, Category.NOTICE, "새 공지: 총회", "총회 안내", "/notices/1");
        service(MORNING, 300).enqueue(everyone, Category.COMMENT_ON_POST, "새 댓글", "댓글", "/community/1");
        disabledService().enqueue(everyone, Category.NOTICE, "새 공지: 꺼짐", "꺼짐", "/notices/2");

        assertThat(outbox.findAll()).singleElement().satisfies(row -> {
            assertThat(row.getRecipientStudentId()).isEqualTo("2026990001");
            assertThat(row.getCategory()).isEqualTo(Category.NOTICE);
            assertThat(row.getSubject()).isEqualTo("[KW COM's] 새 공지: 총회");
            assertThat(row.getStatus()).isEqualTo(Status.PENDING);
        });
    }

    @Test
    void quietHoursHoldMailUntilEight() throws Exception {
        member("2026990001", true);
        service(MORNING, 300).enqueue(List.of("2026990001"), Category.NOTICE, "새 공지: 야간", "본문", "/notices/1");

        service(LocalDateTime.of(2026, 12, 7, 23, 30), 300).drain();
        service(LocalDateTime.of(2026, 12, 8, 7, 59), 300).drain();
        verify(mailSender, never()).send(any(MimeMessage.class));
        assertThat(outbox.findAll()).allMatch(row -> row.getStatus() == Status.PENDING);

        service(LocalDateTime.of(2026, 12, 8, 8, 0), 300).drain();
        ArgumentCaptor<MimeMessage> sent = ArgumentCaptor.forClass(MimeMessage.class);
        verify(mailSender).send(sent.capture());
        MimeMessage mail = sent.getValue();
        assertThat(mail.getRecipients(Message.RecipientType.TO)).extracting(Object::toString)
                .containsExactly("2026990001@example.com");
        assertThat(mail.getSubject()).isEqualTo("[KW COM's] 새 공지: 야간");
        assertThat(mail.getHeader("List-Unsubscribe")[0])
                .startsWith("<https://coms.example/api/notifications/email/unsubscribe?token=");
        assertThat(mail.getHeader("List-Unsubscribe-Post")).containsExactly("List-Unsubscribe=One-Click");
        String text = (String) mail.getContent();
        assertThat(text).contains("바로 가기: https://coms.example/notices/1",
                "알림 설정 바꾸기: https://coms.example/settings",
                "새 공지 메일 끄기: https://coms.example/notifications/unsubscribe?token=",
                "모든 이메일 알림 끄기: https://coms.example/notifications/unsubscribe?token=");
        assertThat(outbox.findAll()).singleElement().extracting(NotificationEmail::getStatus).isEqualTo(Status.SENT);
    }

    @Test
    void aRoundThatRunsIntoQuietHoursStopsAndStampsTheActualSendTime() {
        member("2026990001", true);
        member("2026990002", true);
        LocalDateTime start = MORNING.withHour(22).withMinute(59).withSecond(30);
        LocalDateTime afterSend = MORNING.withHour(23).withMinute(0).withSecond(10);
        service(start, 300).enqueue(List.of("2026990001", "2026990002"), Category.NOTICE, "새 공지: 늦은 밤", "본문", null);
        AtomicReference<Instant> time = new AtomicReference<>(start.atZone(KST).toInstant());
        Clock moving = new Clock() {
            @Override public ZoneId getZone() { return KST; }
            @Override public Clock withZone(ZoneId zone) { return this; }
            @Override public Instant instant() { return time.get(); }
        };
        doAnswer(ignored -> {
            time.set(afterSend.atZone(KST).toInstant());
            return null;
        }).when(mailSender).send(any(MimeMessage.class));

        service(moving, 300, outbox).drain();

        verify(mailSender, times(1)).send(any(MimeMessage.class));
        assertThat(outbox.findAll()).extracting(NotificationEmail::getStatus, NotificationEmail::getSentAt)
                .containsExactlyInAnyOrder(org.assertj.core.groups.Tuple.tuple(Status.SENT, afterSend),
                        org.assertj.core.groups.Tuple.tuple(Status.PENDING, null));
    }

    @Test
    void dailyCapStopsSendingAndTheRestWaitsForTomorrow() {
        for (String id : List.of("2026990001", "2026990002", "2026990003")) {
            member(id, true);
        }
        service(MORNING, 2).enqueue(List.of("2026990001", "2026990002", "2026990003"),
                Category.NOTICE, "새 공지: 상한", "본문", "/notices/1");

        service(MORNING.plusMinutes(1), 2).drain();
        service(MORNING.plusMinutes(2), 2).drain();
        verify(mailSender, times(2)).send(any(MimeMessage.class));
        assertThat(outbox.findAll()).filteredOn(row -> row.getStatus() == Status.PENDING).hasSize(1);

        service(MORNING.plusDays(1), 2).drain();
        verify(mailSender, times(3)).send(any(MimeMessage.class));
    }

    @Test
    void commentsAndRepliesGoOutAsOneEveningDigest() throws Exception {
        member("2026990001", true);
        NotificationPreference digest = new NotificationPreference("2026990001");
        digest.setEmailEnabled(Category.COMMENT_ON_POST, true);
        digest.setEmailEnabled(Category.REPLY_ON_COMMENT, true);
        preferences.save(digest);
        NotificationEmailService morning = service(MORNING, 300);
        morning.enqueue(List.of("2026990001"), Category.COMMENT_ON_POST, "새 댓글", "가님이 내 글에 댓글을 남겼습니다.", "/community/1");
        morning.enqueue(List.of("2026990001"), Category.COMMENT_ON_POST, "새 댓글", "나님이 내 글에 댓글을 남겼습니다.", "/community/2");
        morning.enqueue(List.of("2026990001"), Category.REPLY_ON_COMMENT, "새 답글", "다님이 내 댓글에 답글을 남겼습니다.", "/community/3");

        service(MORNING.plusHours(2), 300).drain();
        verify(mailSender, never()).send(any(MimeMessage.class));

        service(MORNING.withHour(19).withMinute(1), 300).drain();
        ArgumentCaptor<MimeMessage> sent = ArgumentCaptor.forClass(MimeMessage.class);
        verify(mailSender, times(1)).send(sent.capture());
        assertThat(sent.getValue().getSubject()).isEqualTo("[KW COM's] 새 댓글·답글 3건");
        assertThat((String) sent.getValue().getContent()).contains(
                "- 가님이 내 글에 댓글을 남겼습니다.\n  https://coms.example/community/1",
                "- 나님이 내 글에 댓글을 남겼습니다.",
                "- 다님이 내 댓글에 답글을 남겼습니다.",
                "내 글의 새 댓글·내 댓글의 새 답글 메일 끄기");
        assertThat(outbox.findAll()).extracting(NotificationEmail::getStatus)
                .containsExactlyInAnyOrder(Status.SENT, Status.MERGED, Status.MERGED);
    }

    @Test
    void failedSendsRetryWithBackoffThenGiveUpAfterThreeAttempts() {
        member("2026990001", true);
        doThrow(new MailSendException("smtp down")).when(mailSender).send(any(MimeMessage.class));
        service(MORNING, 300).enqueue(List.of("2026990001"), Category.NOTICE, "새 공지: 실패", "본문", "/notices/1");

        service(MORNING, 300).drain();
        NotificationEmail afterFirst = outbox.findAll().getFirst();
        assertThat(afterFirst.getAttempts()).isEqualTo(1);
        assertThat(afterFirst.getNextAttemptAt()).isEqualTo(MORNING.plusMinutes(5));

        service(MORNING.plusMinutes(1), 300).drain();
        verify(mailSender, times(1)).send(any(MimeMessage.class));

        service(MORNING.plusMinutes(5), 300).drain();
        assertThat(outbox.findAll().getFirst().getNextAttemptAt()).isEqualTo(MORNING.plusMinutes(15));
        service(MORNING.plusMinutes(15), 300).drain();

        assertThat(outbox.findAll()).singleElement().satisfies(row -> {
            assertThat(row.getAttempts()).isEqualTo(3);
            assertThat(row.getStatus()).isEqualTo(Status.FAILED);
        });
    }

    @Test
    void aFailedSendEndsTheRoundSoAnSmtpOutageDoesNotHoldTheSchedulerThread() {
        member("2026990001", true);
        member("2026990002", true);
        doThrow(new MailSendException("smtp down")).when(mailSender).send(any(MimeMessage.class));
        service(MORNING, 300).enqueue(List.of("2026990001", "2026990002"), Category.NOTICE, "새 공지: 장애", "본문", null);

        service(MORNING, 300).drain();

        verify(mailSender, times(1)).send(any(MimeMessage.class));
        assertThat(outbox.findAll()).extracting(NotificationEmail::getAttempts).containsExactlyInAnyOrder(1, 0);
        assertThat(outbox.findAll()).allMatch(row -> row.getStatus() == Status.PENDING);
    }

    @Test
    void aSentMailWhoseStatusCannotBeSavedIsNotRetriedAsAFailure() {
        member("2026990001", true);
        member("2026990002", true);
        service(MORNING, 300).enqueue(List.of("2026990001", "2026990002"), Category.NOTICE, "새 공지: 저장 실패", "본문", null);
        NotificationEmailRepository flaky = mock(NotificationEmailRepository.class, AdditionalAnswers.delegatesTo(outbox));
        doThrow(new DataAccessResourceFailureException("db down")).when(flaky)
                .updateDelivery(any(), any(), anyInt(), any(), any());

        service(MORNING, 300, flaky).drain();

        verify(mailSender, times(2)).send(any(MimeMessage.class));
        // Still claimed: the claim lapses after its lease and the row is sent again, uncounted as a failure.
        assertThat(outbox.findAll()).allSatisfy(row -> {
            assertThat(row.getStatus()).isEqualTo(Status.SENDING);
            assertThat(row.getAttempts()).isZero();
        });
        outbox.releaseExpiredClaims(MORNING.plusMinutes(11));
        assertThat(outbox.findAll()).allSatisfy(row -> assertThat(row.getStatus()).isEqualTo(Status.PENDING));
    }

    @Test
    void aRowDeletedWhileTheRoundRunsIsNotWrittenBack() {
        member("2026990001", true);
        service(MORNING, 300).enqueue(List.of("2026990001"), Category.NOTICE, "새 공지: 탈퇴", "본문", null);
        NotificationEmailRepository racing = mock(NotificationEmailRepository.class, AdditionalAnswers.delegatesTo(outbox));
        doAnswer(invocation -> {
            List<NotificationEmail> due = outbox.findTop50ByStatusAndNextAttemptAtLessThanEqualOrderByIdAsc(
                    invocation.getArgument(0), invocation.getArgument(1));
            // The member withdraws between the read and the write: their rows and account go.
            outbox.deleteAll();
            members.deleteAll();
            return due;
        }).when(racing).findTop50ByStatusAndNextAttemptAtLessThanEqualOrderByIdAsc(any(), any());

        service(MORNING, 300, racing).drain();

        verify(mailSender, never()).send(any(MimeMessage.class));
        assertThat(outbox.findAll()).isEmpty();
    }

    @Test
    void unsubscribingAfterEnqueueSkipsTheQueuedMail() {
        member("2026990001", true);
        service(MORNING, 300).enqueue(List.of("2026990001"), Category.NOTICE, "새 공지: 취소", "본문", "/notices/1");
        NotificationPreference off = new NotificationPreference("2026990001");
        off.setEmailEnabled(Category.NOTICE, false);
        preferences.save(off);

        service(MORNING, 300).drain();

        verify(mailSender, never()).send(any(MimeMessage.class));
        assertThat(outbox.findAll()).singleElement().extracting(NotificationEmail::getStatus).isEqualTo(Status.SKIPPED);
    }

    @Test
    void bannedMembersGetNoMailAndABanAfterEnqueueSkipsTheQueuedMail() {
        member("2026990001", true);
        member("2026990002", true);
        member("2026990003", true);
        bannedStudents.save(new BannedStudent("2026990001", null));
        bannedStudents.save(new BannedStudent("2026990002", MORNING.minusHours(1)));
        service(MORNING, 300).enqueue(List.of("2026990001", "2026990002", "2026990003"),
                Category.NOTICE, "새 공지: 차단", "본문", "/notices/1");
        assertThat(outbox.findAll()).extracting(NotificationEmail::getRecipientStudentId)
                .containsExactlyInAnyOrder("2026990002", "2026990003");

        bannedStudents.save(new BannedStudent("2026990003", MORNING.plusDays(1)));
        service(MORNING, 300).drain();

        ArgumentCaptor<MimeMessage> sent = ArgumentCaptor.forClass(MimeMessage.class);
        verify(mailSender, times(1)).send(sent.capture());
        assertThat(outbox.findAll()).extracting(NotificationEmail::getRecipientStudentId, NotificationEmail::getStatus)
                .containsExactlyInAnyOrder(org.assertj.core.groups.Tuple.tuple("2026990002", Status.SENT),
                        org.assertj.core.groups.Tuple.tuple("2026990003", Status.SKIPPED));
    }

    @Test
    void anUnsubscribeThatLosesTheRaceToCreateThePreferenceRowStillApplies() {
        member("2026990001", true);
        // A concurrent request created the row right after this one looked for it.
        preferences.save(new NotificationPreference("2026990001"));
        NotificationPreferenceRepository racing = mock(NotificationPreferenceRepository.class, AdditionalAnswers.delegatesTo(preferences));
        doReturn(Optional.empty())
                .doAnswer(invocation -> preferences.findByMemberStudentId(invocation.getArgument(0)))
                .when(racing).findByMemberStudentId("2026990001");
        Clock clock = Clock.fixed(MORNING.atZone(KST).toInstant(), KST);
        String token = new EmailUnsubscribeTokens("test-secret-key-with-at-least-32-chars", clock)
                .issue(members.findByStudentId("2026990001").orElseThrow().getId(), Set.of(Category.NOTICE));

        EmailUnsubscribeResponse response = service(clock, 300, outbox, racing).unsubscribe(token);

        assertThat(response.categories()).containsExactly("새 공지");
        verify(racing, times(2)).findByMemberStudentId("2026990001");
        assertThat(preferences.findAll()).singleElement()
                .satisfies(saved -> assertThat(saved.isEmailEnabled(Category.NOTICE)).isFalse());
    }

    @Test
    void purgeDropsRowsOlderThanAWeek() {
        member("2026990001", true);
        service(MORNING.minusDays(8), 300).enqueue(List.of("2026990001"), Category.NOTICE, "옛 공지", "본문", null);
        service(MORNING.minusDays(6), 300).enqueue(List.of("2026990001"), Category.NOTICE, "최근 공지", "본문", null);

        service(MORNING, 300).purge();

        assertThat(outbox.findAll()).extracting(NotificationEmail::getSubject).containsExactly("[KW COM's] 최근 공지");
    }

    @Test
    void eveningReminderQueuesTomorrowsEventsOnly() {
        member("2026990001", true);
        clubEvents.deleteAll();
        clubEvents.save(event("내일 총회", MORNING.plusDays(1).withHour(18)));
        clubEvents.save(event("모레 MT", MORNING.plusDays(2).withHour(9)));

        service(MORNING.withHour(18), 300).enqueueEventReminders();

        assertThat(outbox.findAll()).singleElement().satisfies(row -> {
            assertThat(row.getCategory()).isEqualTo(Category.EVENT_REMINDER);
            assertThat(row.getSubject()).isEqualTo("[KW COM's] 내일 일정: 내일 총회");
            assertThat(row.getBody()).contains("12월 8일 (화) 18:00");
            assertThat(row.getLinkPath()).startsWith("/activity-events/");
        });
    }

    @Test
    void cancellingAnEventSkipsOnlyItsQueuedMail() {
        member("2026990001", true);
        NotificationEmailService service = service(MORNING, 300);
        service.enqueue(List.of("2026990001"), Category.EVENT_REMINDER, "내일 일정: 취소", "본문", "/activity-events/7");
        service.enqueue(List.of("2026990001"), Category.CLUB_EVENT, "새 일정: 취소", "본문", "/activity-events/7");
        service.enqueue(List.of("2026990001"), Category.CLUB_EVENT, "새 일정: 유지", "본문", "/activity-events/8");

        service.cancelClubEvent(7L);

        assertThat(outbox.findAll()).extracting(NotificationEmail::getLinkPath, NotificationEmail::getStatus)
                .containsExactlyInAnyOrder(org.assertj.core.groups.Tuple.tuple("/activity-events/7", Status.SKIPPED),
                        org.assertj.core.groups.Tuple.tuple("/activity-events/7", Status.SKIPPED),
                        org.assertj.core.groups.Tuple.tuple("/activity-events/8", Status.PENDING));
    }

    @Test
    void reminderThatComesDueAfterItsEventStartedIsSkipped() {
        member("2026990001", true);
        clubEvents.deleteAll();
        clubEvents.save(event("아침 총회", MORNING.plusDays(1).withHour(9)));
        service(MORNING.withHour(18), 300).enqueueEventReminders();

        service(MORNING.plusDays(1).withHour(9).withMinute(30), 300).drain();

        verify(mailSender, never()).send(any(MimeMessage.class));
        assertThat(outbox.findAll()).singleElement().extracting(NotificationEmail::getStatus).isEqualTo(Status.SKIPPED);
    }

    @Test
    void digestSlotIsTheNextSevenPm() {
        assertThat(NotificationEmailService.nextDigestAt(MORNING)).isEqualTo(MORNING.withHour(19));
        assertThat(NotificationEmailService.nextDigestAt(MORNING.withHour(19)))
                .isEqualTo(MORNING.plusDays(1).withHour(19));
        assertThat(Set.of(23, 0, 7)).allMatch(hour -> NotificationEmailService.isQuietHours(MORNING.withHour(hour)));
        assertThat(Set.of(8, 12, 22)).noneMatch(hour -> NotificationEmailService.isQuietHours(MORNING.withHour(hour)));
    }

    private NotificationEmailService service(LocalDateTime kst, int dailyCap) {
        return service(kst, dailyCap, outbox);
    }

    private NotificationEmailService service(LocalDateTime kst, int dailyCap, NotificationEmailRepository outbox) {
        return service(Clock.fixed(kst.atZone(KST).toInstant(), KST), dailyCap, outbox);
    }

    private NotificationEmailService service(Clock clock, int dailyCap, NotificationEmailRepository outbox) {
        return service(clock, dailyCap, outbox, preferences);
    }

    private NotificationEmailService service(Clock clock, int dailyCap, NotificationEmailRepository outbox,
                                             NotificationPreferenceRepository preferences) {
        return new NotificationEmailService(outbox, preferences, members, clubEvents,
                new BannedStudentService(bannedStudents, clock), mailSender,
                new EmailUnsubscribeTokens("test-secret-key-with-at-least-32-chars", clock), transactionManager, clock,
                true, true, dailyCap, "no-reply@coms.example", "https://coms.example/");
    }

    private NotificationEmailService disabledService() {
        Clock clock = Clock.fixed(MORNING.atZone(KST).toInstant(), KST);
        return new NotificationEmailService(outbox, preferences, members, clubEvents,
                new BannedStudentService(bannedStudents, clock), mailSender,
                new EmailUnsubscribeTokens("test-secret-key-with-at-least-32-chars", clock), transactionManager, clock,
                false, true, 300, "no-reply@coms.example", "https://coms.example");
    }

    private static ClubEvent event(String title, LocalDateTime startsAt) {
        ClubEvent event = new ClubEvent();
        event.setTitle(title);
        event.setStartsAt(startsAt);
        event.setEndsAt(startsAt.plusHours(2));
        event.setCreatedBy("2026990001");
        event.setCreatedByName("회장");
        event.setCreatedAt(MORNING);
        event.setUpdatedAt(MORNING);
        return event;
    }

    private void member(String studentId, boolean verified) {
        Member member = new Member();
        member.setStudentId(studentId);
        member.setName("회원" + studentId.substring(studentId.length() - 1));
        member.setEmail(studentId + "@example.com");
        member.setPassword("unused");
        member.setEmailVerified(verified);
        members.save(member);
    }
}
