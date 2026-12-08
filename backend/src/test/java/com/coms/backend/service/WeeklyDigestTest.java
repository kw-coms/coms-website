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
import com.coms.backend.dto.WeeklyDigestResponse;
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
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.test.context.bean.override.mockito.MockitoBean;

import java.time.Clock;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;

@SpringBootTest(properties = {
        "jwt.secret=test-secret-key-with-at-least-32-chars",
        "spring.datasource.url=jdbc:h2:mem:weekly-digest-test;MODE=PostgreSQL;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1",
        "mail.enabled=true",
        "notification.email.enabled=true",
        "notification.email.drain-delay-ms=3600000"
})
class WeeklyDigestTest {

    private static final String ON = "2026880001";
    private static final String OFF = "2026880002";
    private static final String NO_ROW = "2026880003";
    private static final String LEADER = "2026880004";

    @Autowired WeeklyDigestService digests;
    @Autowired NotificationEmailService mail;
    @Autowired NotificationEmailRepository outbox;
    @Autowired NotificationPreferenceRepository preferences;
    @Autowired MemberRepository members;
    @Autowired ClubActivityRepository activities;
    @Autowired NoticeRepository notices;
    @Autowired StudyGroupRepository groups;
    @Autowired StudyGroupMemberRepository memberships;
    @Autowired StudySessionRepository sessions;
    @Autowired BannedStudentService banned;
    @Autowired EmailUnsubscribeTokens tokens;
    @Autowired Clock clock;
    @MockitoBean JavaMailSender mailSender;

    private LocalDate today;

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
        today = LocalDate.now(clock);
        for (String id : List.of(ON, OFF, NO_ROW, LEADER)) member(id);
        preference(ON, true);
        preference(OFF, false);
    }

    @Test
    void weekRunsMondayToSundayAcrossTheEdges() {
        LocalDate monday = LocalDate.of(2026, 12, 7);
        for (int i = 0; i < 7; i++) {
            var week = WeeklyDigestSource.Week.containing(monday.plusDays(i));
            assertThat(week.start()).isEqualTo(monday);
            assertThat(week.end()).isEqualTo(LocalDate.of(2026, 12, 13));
        }
        // Sunday night belongs to the old week, Monday 00:00 to the new one.
        assertThat(WeeklyDigestSource.Week.containing(LocalDate.of(2026, 12, 13)).start()).isEqualTo(monday);
        assertThat(WeeklyDigestSource.Week.containing(LocalDate.of(2026, 12, 14)).start()).isEqualTo(LocalDate.of(2026, 12, 14));
        // Month and year boundaries.
        assertThat(WeeklyDigestSource.Week.containing(LocalDate.of(2027, 1, 1)).start()).isEqualTo(LocalDate.of(2026, 12, 28));
    }

    @Test
    void onlyMembersWhoOptedInGetTheMail() {
        digests.enqueueWeeklyMail(today);
        List<NotificationEmail> rows = outbox.findAll();
        assertThat(rows).extracting(NotificationEmail::getRecipientStudentId).containsExactly(ON);
        assertThat(rows.getFirst().getCategory()).isEqualTo(Category.WEEKLY_DIGEST);
        assertThat(rows.getFirst().getLinkPath()).isEqualTo("/weekly");
    }

    @Test
    void theSameWeekIsNeverQueuedTwiceButTheNextWeekIs() {
        LocalDate monday = WeeklyDigestSource.Week.containing(today).start();
        digests.enqueueWeeklyMail(monday);
        digests.enqueueWeeklyMail(monday.plusDays(6));
        assertThat(outbox.count()).isEqualTo(1);
        digests.enqueueWeeklyMail(monday.plusDays(7));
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
        digests.enqueueWeeklyMail(today);
        assertThat(outbox.findAll()).extracting(NotificationEmail::getRecipientStudentId).containsExactly(ON);
    }

    @Test
    void unsubscribeLinkTurnsTheDigestOffAndStopsTheNextMail() {
        long memberId = members.findByStudentId(ON).orElseThrow().getId();
        String token = tokens.issue(memberId, Set.of(Category.WEEKLY_DIGEST));
        var response = mail.unsubscribe(token);
        assertThat(response.categories()).containsExactly("주간 소식");
        assertThat(preferences.findByMemberStudentId(ON).orElseThrow().isEmailEnabled(Category.WEEKLY_DIGEST)).isFalse();
        digests.enqueueWeeklyMail(today.plusDays(14));
        assertThat(outbox.count()).isZero();
    }

    @Test
    void digestListsThisWeeksThingsAndNamesNoOtherMember() {
        activity("이번 주 정기 회의");
        Notice notice = new Notice();
        notice.setTitle("새 공지 제목");
        notice.setContent("본문");
        notice.setAuthor("작성자 이름");
        notice.setAuthorStudentId(LEADER);
        notices.saveAndFlush(notice);
        studyGroup("내 스터디", StudyGroup.Status.ACTIVE, true, "오늘의 주제");
        studyGroup("남이 연 모집", StudyGroup.Status.RECRUITING, false, "안 보임");

        WeeklyDigestResponse digest = digests.digestFor(ON, today);
        assertThat(digest.sections()).extracting(WeeklyDigestResponse.Section::key)
                .containsExactly("schedule", "notices", "study", "recruiting");
        assertThat(titles(digest, "schedule")).containsExactly("이번 주 정기 회의");
        assertThat(titles(digest, "notices")).containsExactly("새 공지 제목");
        assertThat(titles(digest, "study")).containsExactly("[내 스터디] 1회차 오늘의 주제");
        assertThat(titles(digest, "recruiting")).containsExactly("남이 연 모집");

        digests.enqueueWeeklyMail(today);
        String body = outbox.findAll().getFirst().getBody();
        assertThat(body).contains("이번 주 정기 회의", "새 공지 제목", "[내 스터디] 1회차 오늘의 주제", "남이 연 모집")
                .doesNotContain("작성자 이름", "회원" + LEADER.substring(LEADER.length() - 1) + "\n");
        assertThat(body.length()).isLessThanOrEqualTo(1000);
    }

    @Test
    void emptyWeekStillProducesAllBlocks() {
        WeeklyDigestResponse digest = digests.digestFor(ON, today);
        assertThat(digest.sections()).hasSize(4).allSatisfy(s -> assertThat(s.items()).isEmpty());
        assertThat(WeeklyDigestService.mailBody(digest)).contains("이번 주는 없음");
    }

    private static List<String> titles(WeeklyDigestResponse digest, String key) {
        return digest.sections().stream().filter(s -> s.key().equals(key)).findFirst().orElseThrow()
                .items().stream().map(WeeklyDigestResponse.Item::title).toList();
    }

    private void activity(String title) {
        ClubActivity a = new ClubActivity();
        a.setTitle(title);
        a.setCategory("EVENT");
        a.setKind(ClubActivity.Kind.SCHEDULE);
        a.setEventDate(WeeklyDigestSource.Week.containing(today).start());
        a.setCreatedBy(LEADER);
        a.setCreatedAt(LocalDateTime.now());
        a.setUpdatedAt(LocalDateTime.now());
        activities.saveAndFlush(a);
    }

    private void studyGroup(String name, StudyGroup.Status status, boolean mine, String topic) {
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
        s.setDate(WeeklyDigestSource.Week.containing(today).end());
        s.setTopic(topic);
        sessions.saveAndFlush(s);
    }

    private void preference(String studentId, boolean weekly) {
        NotificationPreference p = preferences.findByMemberStudentId(studentId)
                .orElseGet(() -> new NotificationPreference(studentId));
        p.setEmailEnabled(Category.WEEKLY_DIGEST, weekly);
        preferences.saveAndFlush(p);
    }

    private void member(String studentId) {
        Member m = new Member();
        m.setStudentId(studentId);
        m.setName("회원" + studentId.substring(studentId.length() - 1));
        m.setEmail(studentId + "@example.com");
        m.setPassword("unused");
        m.setEmailVerified(true);
        members.saveAndFlush(m);
    }
}
