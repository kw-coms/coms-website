package com.coms.backend.service;

import com.coms.backend.domain.ClubActivity;
import com.coms.backend.domain.Member;
import com.coms.backend.domain.Notice;
import com.coms.backend.domain.NotificationEmail;
import com.coms.backend.domain.NotificationEmail.Category;
import com.coms.backend.domain.NotificationPreference;
import com.coms.backend.domain.StudyGroup;
import com.coms.backend.domain.StudyGroupMember;
import com.coms.backend.domain.StudySession;
import com.coms.backend.dto.NotificationPreferencesRequest;
import com.coms.backend.dto.WeeklyDigestItem;
import com.coms.backend.dto.WeeklyDigestResponse;
import com.coms.backend.dto.WeeklyDigestSection;
import com.coms.backend.repository.ClubActivityRepository;
import com.coms.backend.repository.MemberRepository;
import com.coms.backend.repository.NoticeRepository;
import com.coms.backend.repository.NotificationEmailRepository;
import com.coms.backend.repository.NotificationPreferenceRepository;
import com.coms.backend.repository.StudyGroupMemberRepository;
import com.coms.backend.repository.StudyGroupRepository;
import com.coms.backend.repository.StudySessionRepository;
import com.coms.backend.security.EmailUnsubscribeTokens;
import org.junit.jupiter.api.BeforeEach;
import org.mockito.ArgumentCaptor;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.test.context.bean.override.mockito.MockitoBean;

import com.coms.backend.repository.BannedStudentRepository;
import com.coms.backend.repository.ClubEventRepository;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.mail.internet.MimeMessage;
import org.springframework.transaction.PlatformTransactionManager;

import java.time.Clock;
import java.time.ZoneId;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.reset;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@SpringBootTest(properties = {
        "jwt.secret=test-secret-key-with-at-least-32-chars",
        "spring.datasource.url=jdbc:h2:mem:weekly-digest-test;MODE=PostgreSQL;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1",
        "mail.enabled=true",
        "notification.email.enabled=true",
        "notification.email.drain-delay-ms=3600000"
})
class WeeklyDigestTest {

    private static final ZoneId KST = ZoneId.of("Asia/Seoul");
    private static final String ON = "2026880001";
    private static final String OFF = "2026880002";
    private static final String NO_ROW = "2026880003";
    private static final String LEADER = "2026880004";
    private static final String LEADER_NAME = "김철수";

    @Autowired WeeklyDigestService digests;
    @Autowired NotificationEmailService mail;
    @Autowired NotificationService notificationService;
    @Autowired NotificationEmailRepository outbox;
    @Autowired NotificationPreferenceRepository preferences;
    @Autowired MemberRepository members;
    @Autowired ClubActivityRepository activities;
    @Autowired NoticeRepository notices;
    @Autowired StudyGroupRepository groups;
    @Autowired StudyGroupMemberRepository memberships;
    @Autowired StudySessionRepository sessions;
    @Autowired BannedStudentService banned;
    @Autowired BannedStudentRepository bannedStudents;
    @Autowired ClubEventRepository clubEvents;
    @Autowired PlatformTransactionManager transactionManager;
    @Autowired EmailUnsubscribeTokens tokens;
    @Autowired Clock clock;
    @MockitoBean JavaMailSender mailSender;

    private LocalDateTime now;
    private LocalDate today;
    private LocalDate monday;

    @BeforeEach
    void setUp() {
        outbox.deleteAll();
        preferences.deleteAll();
        sessions.deleteAll();
        memberships.deleteAll();
        groups.deleteAll();
        notices.deleteAll();
        activities.deleteAll();
        members.deleteAll();
        bannedStudents.deleteAll();
        now = LocalDateTime.now(clock);
        today = now.toLocalDate();
        monday = WeeklyDigestSource.Week.containing(today).start();
        member(ON, "홍길동");
        member(OFF, "이영희");
        member(NO_ROW, "박민수");
        member(LEADER, LEADER_NAME);
        preference(ON, true);
        preference(OFF, false);
        reset(mailSender);
        when(mailSender.createMimeMessage()).thenAnswer(i -> new MimeMessage(jakarta.mail.Session.getInstance(new java.util.Properties())));
    }

    @Test
    void weekRunsMondayToSundayAcrossTheEdges() {
        LocalDate week = LocalDate.of(2026, 12, 7);
        for (int i = 0; i < 7; i++) {
            var w = WeeklyDigestSource.Week.containing(week.plusDays(i));
            assertThat(w.start()).isEqualTo(week);
            assertThat(w.end()).isEqualTo(LocalDate.of(2026, 12, 13));
        }
        assertThat(WeeklyDigestSource.Week.containing(LocalDate.of(2026, 12, 14)).start()).isEqualTo(LocalDate.of(2026, 12, 14));
        assertThat(WeeklyDigestSource.Week.containing(LocalDate.of(2027, 1, 1)).start()).isEqualTo(LocalDate.of(2026, 12, 28));
    }

    @Test
    void onlyMembersWhoOptedInGetTheMail() {
        digests.enqueueWeeklyMail(now);
        List<NotificationEmail> rows = outbox.findAll();
        assertThat(rows).extracting(NotificationEmail::getRecipientStudentId).containsExactly(ON);
        assertThat(rows.getFirst().getCategory()).isEqualTo(Category.WEEKLY_DIGEST);
        assertThat(rows.getFirst().getLinkPath()).isEqualTo("/weekly");
    }

    @Test
    void theSameWeekIsNeverQueuedTwiceButTheNextWeekIs() {
        digests.enqueueWeeklyMail(monday.atTime(10, 0));
        digests.enqueueWeeklyMail(monday.plusDays(6).atTime(12, 0));
        assertThat(outbox.count()).isEqualTo(1);
        digests.enqueueWeeklyMail(monday.plusDays(7).atTime(10, 0));
        assertThat(outbox.count()).isEqualTo(2);
    }

    @Test
    void bannedAndWithdrawnMembersGetNothing() {
        preference(NO_ROW, true);
        preference(LEADER, true);
        banned.ban(NO_ROW, "6H");
        members.delete(members.findByStudentId(LEADER).orElseThrow());
        members.flush();
        outbox.deleteAll();
        digests.enqueueWeeklyMail(now);
        assertThat(outbox.findAll()).extracting(NotificationEmail::getRecipientStudentId).containsExactly(ON);
    }

    @Test
    void catchUpFillsWhatIsMissingInsideTheWindowAndNothingOutsideIt() {
        digests.runIfDue(monday.atTime(7, 59));
        assertThat(outbox.count()).isZero();

        // Down at 08:00 and halfway through: ON is queued, NO_ROW opted in but is still missing.
        digests.runIfDue(monday.atTime(8, 0));
        assertThat(outbox.count()).isEqualTo(1);
        preference(NO_ROW, true);
        digests.runIfDue(monday.atTime(12, 0));
        digests.runIfDue(monday.atTime(13, 0));
        assertThat(outbox.findAll()).extracting(NotificationEmail::getRecipientStudentId).containsExactlyInAnyOrder(ON, NO_ROW);

        // Tuesday 08:00 is past the queueing window and is not a new week's.
        preference(LEADER, true);
        digests.runIfDue(monday.plusDays(1).atTime(8, 0));
        assertThat(outbox.count()).isEqualTo(2);
    }

    @Test
    void aWeeklyMailIsDroppedAfterTuesdayNoonButAMondayNightOneStillGoesOutAtTuesday0800() throws Exception {
        NotificationEmail row = new NotificationEmail(ON, Category.WEEKLY_DIGEST, "[KW COM's] 이번 주 소식", "본문", "/weekly",
                monday.atTime(23, 30), monday.atTime(23, 30));
        outbox.saveAndFlush(row);
        pinned(monday.plusDays(1).atTime(13, 0)).drain();
        assertThat(outbox.findAll().getFirst().getStatus()).isEqualTo(NotificationEmail.Status.SKIPPED);
        verify(mailSender, never()).send(any(MimeMessage.class));

        // Queued by a restart late Monday, held by quiet hours, released at 08:00 Tuesday.
        outbox.deleteAll();
        outbox.saveAndFlush(new NotificationEmail(ON, Category.WEEKLY_DIGEST, "[KW COM's] 이번 주 소식", "본문", "/weekly",
                monday.atTime(23, 30), monday.plusDays(1).atTime(8, 0)));
        pinned(monday.plusDays(1).atTime(8, 30)).drain();
        assertThat(outbox.findAll().getFirst().getStatus()).isEqualTo(NotificationEmail.Status.SENT);
    }

    @Test
    void aRowClaimedForSendingIsSkippedWhenItsContentIsDeletedAndRecoveryDoesNotRevive() throws Exception {
        NotificationEmail row = outbox.saveAndFlush(new NotificationEmail(ON, Category.NOTICE, "s", "b", "/notices/9", now, now));
        assertThat(outbox.claim(row.getId(), now.plusMinutes(10))).isEqualTo(1);
        assertThat(outbox.skipPendingByLinkPath("/notices/9")).isEqualTo(1);
        outbox.releaseExpiredClaims(now.plusMinutes(11));
        assertThat(outbox.findAll().getFirst().getStatus()).isEqualTo(NotificationEmail.Status.SKIPPED);
        pinned(now.plusMinutes(12)).drain();
        verify(mailSender, never()).send(any(MimeMessage.class));
    }

    @Test
    void aFailingCatchUpAtStartupDoesNotStopTheBoot() {
        NotificationPreferenceRepository broken = org.mockito.Mockito.mock(NotificationPreferenceRepository.class);
        when(broken.findStudentIdsWithWeeklyDigestOn()).thenThrow(new IllegalStateException("db down"));
        @SuppressWarnings("unchecked")
        org.springframework.beans.factory.ObjectProvider<WeeklyDigestSource> none = org.mockito.Mockito.mock(org.springframework.beans.factory.ObjectProvider.class);
        when(none.orderedStream()).thenReturn(java.util.stream.Stream.empty());
        Clock mondayNoon = Clock.fixed(monday.atTime(12, 0).atZone(KST).toInstant(), KST);
        WeeklyDigestService service = new WeeklyDigestService(none, mail, broken, outbox, mondayNoon);
        org.assertj.core.api.Assertions.assertThatCode(service::catchUpAtStartup).doesNotThrowAnyException();
    }

    @Test
    void unsubscribeLinkInTheSentMailSticksEvenWhenAnOlderTabSavesLater() throws Exception {
        digests.enqueueWeeklyMail(monday.atTime(8, 0));
        // Dated to the Monday itself so a pinned-clock drain finds it due.
        NotificationEmail queued = outbox.findAll().getFirst();
        outbox.deleteAll();
        outbox.saveAndFlush(new NotificationEmail(ON, Category.WEEKLY_DIGEST, queued.getSubject(), queued.getBody(),
                "/weekly", monday.atTime(8, 0), monday.atTime(8, 0)));
        ArgumentCaptor<MimeMessage> sent = ArgumentCaptor.forClass(MimeMessage.class);
        pinned(monday.atTime(10, 0)).drain();
        verify(mailSender).send(sent.capture());
        String text = (String) sent.getValue().getContent();
        Matcher link = Pattern.compile("주간 소식 메일 끄기: \\S+token=(\\S+)").matcher(text);
        assertThat(link.find()).as(text).isTrue();

        var response = mail.unsubscribe(link.group(1));
        assertThat(response.categories()).containsExactly("주간 소식");
        assertThat(preferences.findByMemberStudentId(ON).orElseThrow().isEmailEnabled(Category.WEEKLY_DIGEST)).isFalse();

        // A tab opened before the unsubscribe saves one other switch: only that switch is sent.
        notificationService.updatePreferences(ON, new NotificationPreferencesRequest(
                false, null, null, null, null, null, null, null, null, null, null, null, null, null));
        var saved = preferences.findByMemberStudentId(ON).orElseThrow();
        assertThat(saved.isCommentOnPost()).isFalse();
        assertThat(saved.isEmailEnabled(Category.WEEKLY_DIGEST)).isFalse();

        digests.enqueueWeeklyMail(monday.plusDays(7).atTime(8, 0));
        assertThat(outbox.count()).isEqualTo(1);
    }

    @Test
    void claimingARowWorksOnceAndOnlyAClaimedRowCanBeUpdated() {
        NotificationEmail row = outbox.saveAndFlush(new NotificationEmail(ON, Category.NOTICE, "s", "b", null, now, now));
        assertThat(outbox.updateDelivery(row.getId(), NotificationEmail.Status.SENT, 1, now, now)).isZero();
        assertThat(outbox.claim(row.getId(), now.plusMinutes(10))).isEqualTo(1);
        assertThat(outbox.claim(row.getId(), now.plusMinutes(10))).isZero();
        assertThat(outbox.releaseExpiredClaims(now)).isZero();
        assertThat(outbox.releaseExpiredClaims(now.plusMinutes(11))).isEqualTo(1);
        assertThat(outbox.claim(row.getId(), now.plusMinutes(10))).isEqualTo(1);
        assertThat(outbox.updateDelivery(row.getId(), NotificationEmail.Status.SENT, 1, now, now)).isEqualTo(1);
    }

    @Test
    void aDemotedMemberNoLongerGetsStudySessionsOnThePageOrInTheMail() throws Exception {
        studyGroup("내 스터디", StudyGroup.Status.ACTIVE, true, "비밀 주제");
        assertThat(titles(digests.digestFor(ON, now), "study")).containsExactly("[내 스터디] 1회차");

        Member me = members.findByStudentId(ON).orElseThrow();
        me.setRole(Member.Role.ASSOCIATE);
        members.saveAndFlush(me);
        assertThat(titles(digests.digestFor(ON, now), "study")).isEmpty();
    }

    @Test
    void mailKeepsStudyTitlesAndDatesButNeverTheTopicWhilePageKeepsIt() {
        activity("이번 주 정기 회의");
        studyGroup("내 스터디", StudyGroup.Status.ACTIVE, true, "오늘의 주제");
        studyGroup("남이 연 모집", StudyGroup.Status.RECRUITING, false, "안 보임");
        StudyGroup hidden = studyGroup("숨긴 모집", StudyGroup.Status.RECRUITING, false, "숨김");
        hidden.setHidden(true);
        groups.saveAndFlush(hidden);

        WeeklyDigestResponse digest = digests.digestFor(ON, now);
        WeeklyDigestItem study = digest.sections().stream().filter(s -> s.key().equals("study")).findFirst().orElseThrow().items().getFirst();
        assertThat(study.detail()).isEqualTo("오늘의 주제");
        assertThat(titles(digest, "recruiting")).containsExactly("남이 연 모집");

        digests.enqueueWeeklyMail(now);
        String body = outbox.findAll().getFirst().getBody();
        assertThat(body).contains("이번 주 정기 회의", "[내 스터디] 1회차 · ", "남이 연 모집").doesNotContain("오늘의 주제");
    }

    @Test
    void aSessionWithABlankTopicShowsNoTopicText() {
        studyGroup("내 스터디", StudyGroup.Status.ACTIVE, true, " ");
        WeeklyDigestResponse digest = digests.digestFor(ON, now);
        WeeklyDigestItem study = digest.sections().stream().filter(s -> s.key().equals("study")).findFirst().orElseThrow().items().getFirst();
        assertThat(study.title()).isEqualTo("[내 스터디] 1회차");
        assertThat(study.detail()).isNull();
    }

    @Test
    void noOtherMembersNameOrStudentIdReachesTheMailOrTheJson() throws Exception {
        Notice notice = new Notice();
        notice.setTitle("새 공지 제목");
        notice.setContent("본문");
        notice.setAuthor(LEADER_NAME);
        notice.setAuthorStudentId(LEADER);
        notices.saveAndFlush(notice);
        studyGroup("내 스터디", StudyGroup.Status.ACTIVE, true, "주제");
        studyGroup("모집 스터디", StudyGroup.Status.RECRUITING, false, "주제");

        digests.enqueueWeeklyMail(now);
        String body = outbox.findAll().getFirst().getBody();
        String json = new ObjectMapper().findAndRegisterModules().writeValueAsString(digests.digestFor(ON, now));
        assertThat(body).contains("새 공지 제목", "모집 스터디");
        for (String text : List.of(body, json)) {
            assertThat(text).doesNotContain(LEADER_NAME, LEADER, "이영희", "박민수", OFF, NO_ROW);
        }
    }

    @Test
    void aFullWeekStillFitsTheBodyWithEverySectionAndTheRestAsMore() {
        List<WeeklyDigestSection> sections = List.of(
                section("schedule", "이번 주 일정", 12), section("notices", "지난 7일의 새 공지", 12),
                section("study", "내 스터디 이번 주 회차", 12), section("recruiting", "모집 중인 스터디", 12));
        String body = WeeklyDigestService.mailBody(new WeeklyDigestResponse(monday, monday.plusDays(6), sections));
        assertThat(body.length()).isLessThanOrEqualTo(WeeklyDigestService.MAIL_BODY_MAX);
        assertThat(body).contains("[이번 주 일정]", "[지난 7일의 새 공지]", "[내 스터디 이번 주 회차]", "[모집 중인 스터디]", "외 ");
        assertThat(body).doesNotEndWith("…");
        assertThat(body.lines().filter(l -> l.startsWith("- ")).count()).isGreaterThanOrEqualTo(8);
    }

    @Test
    void emptyWeekStillProducesAllBlocks() {
        WeeklyDigestResponse digest = digests.digestFor(ON, now);
        assertThat(digest.sections()).hasSize(4).allSatisfy(s -> assertThat(s.items()).isEmpty());
        assertThat(WeeklyDigestService.mailBody(digest)).contains("이번 주는 없음");
    }

    private WeeklyDigestSection section(String key, String title, int count) {
        List<WeeklyDigestItem> items = new java.util.ArrayList<>();
        for (int i = 0; i < count; i++) {
            items.add(new WeeklyDigestItem("아주 긴 제목의 항목 번호 " + i + " 입니다 길게 길게 길게 길게 길게", "12월 9일 (수) 18:00", null, "/x"));
        }
        return new WeeklyDigestSection(key, title, items);
    }

    private NotificationEmailService pinned(LocalDateTime at) {
        Clock fixed = Clock.fixed(at.atZone(KST).toInstant(), KST);
        return new NotificationEmailService(outbox, preferences, members, clubEvents,
                new BannedStudentService(bannedStudents, fixed), mailSender,
                new EmailUnsubscribeTokens("test-secret-key-with-at-least-32-chars", fixed), transactionManager, fixed,
                true, true, 300, "no-reply@coms.example", "https://coms.example");
    }

    private static List<String> titles(WeeklyDigestResponse digest, String key) {
        return digest.sections().stream().filter(s -> s.key().equals(key)).findFirst().orElseThrow()
                .items().stream().map(WeeklyDigestItem::title).toList();
    }

    private void activity(String title) {
        ClubActivity a = new ClubActivity();
        a.setTitle(title);
        a.setCategory("EVENT");
        a.setKind(ClubActivity.Kind.SCHEDULE);
        a.setEventDate(monday);
        a.setCreatedBy(LEADER);
        a.setCreatedAt(LocalDateTime.now());
        a.setUpdatedAt(LocalDateTime.now());
        activities.saveAndFlush(a);
    }

    private StudyGroup studyGroup(String name, StudyGroup.Status status, boolean mine, String topic) {
        StudyGroup g = new StudyGroup();
        g.setName(name);
        g.setTerm("2026 2학기");
        g.setStatus(status);
        g.setCreatedBy(LEADER);
        g.setLeaderStudentId(LEADER);
        g = groups.saveAndFlush(g);
        StudyGroupMember row = new StudyGroupMember();
        row.setGroupId(g.getId());
        row.setStudentId(mine ? ON : LEADER);
        row.setStatus(StudyGroupMember.Status.APPROVED);
        memberships.saveAndFlush(row);
        StudySession s = new StudySession();
        s.setGroupId(g.getId());
        s.setRoundNo(1);
        s.setDate(monday.plusDays(6));
        s.setTopic(topic);
        sessions.saveAndFlush(s);
        return g;
    }

    private void preference(String studentId, boolean weekly) {
        NotificationPreference p = preferences.findByMemberStudentId(studentId)
                .orElseGet(() -> new NotificationPreference(studentId));
        p.setEmailEnabled(Category.WEEKLY_DIGEST, weekly);
        preferences.saveAndFlush(p);
    }

    private void member(String studentId, String name) {
        Member m = new Member();
        m.setStudentId(studentId);
        m.setName(name);
        m.setEmail(studentId + "@example.com");
        m.setPassword("unused");
        m.setEmailVerified(true);
        members.saveAndFlush(m);
    }
}
