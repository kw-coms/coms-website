package com.coms.backend.controller;

import com.coms.backend.domain.ClubActivity;
import com.coms.backend.domain.Member;
import com.coms.backend.domain.StudyGroup;
import com.coms.backend.domain.StudyGroupMember;
import com.coms.backend.domain.StudySession;
import com.coms.backend.repository.CalendarFeedTokenRepository;
import com.coms.backend.repository.ClubActivityRepository;
import com.coms.backend.repository.MemberRepository;
import com.coms.backend.repository.StudyGroupMemberRepository;
import com.coms.backend.repository.StudyGroupRepository;
import com.coms.backend.repository.StudySessionRepository;
import com.coms.backend.service.BannedStudentService;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneId;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest(properties = {
        "jwt.secret=test-secret-key-with-at-least-32-chars",
        "cors.allowed-origins=https://coms.kw.ac.kr",
        "spring.datasource.url=jdbc:h2:mem:calendar-feed-test;MODE=PostgreSQL;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1"
})
@AutoConfigureMockMvc
@Transactional
class CalendarFeedIntegrationTest {
    private static final String ORIGIN = "https://coms.kw.ac.kr";
    private static final String ME = "2026100001";
    private static final String OTHER = "2026100002";
    private static final ObjectMapper JSON = new ObjectMapper();

    @Autowired MockMvc mvc;
    @Autowired ClubActivityRepository activities;
    @Autowired MemberRepository members;
    @Autowired StudyGroupRepository groups;
    @Autowired StudyGroupMemberRepository memberships;
    @Autowired StudySessionRepository sessions;
    @Autowired com.coms.backend.repository.GroupEventRepository groupEvents;
    @Autowired BannedStudentService banned;
    @Autowired com.coms.backend.service.AdminService adminService;
    @Autowired com.coms.backend.service.AuthService authService;
    @Autowired CalendarFeedTokenRepository tokenRepository;
    @Autowired com.coms.backend.repository.ExternalContestRepository contests;

    @BeforeEach
    void seed() {
        member(ME);
        member(OTHER);
        activity("공개 행사", ClubActivity.Kind.ACTIVITY, true);
        activity("회원 전용 일정", ClubActivity.Kind.SCHEDULE, false);
        activity("달력에 안 나오는 활동", ClubActivity.Kind.ACTIVITY, false);
        Long mine = studyGroup("내 스터디", ME, StudyGroupMember.Status.APPROVED, "내 회차");
        studyGroup("남의 스터디", OTHER, StudyGroupMember.Status.APPROVED, "남의 회차");
        studyGroup("대기 중 스터디", ME, StudyGroupMember.Status.PENDING, "대기 회차");
        assertThat(mine).isNotNull();
    }

    @Test
    void publicFeedHasOnlyPublicTimelineEventsAndNoAuthIsNeeded() throws Exception {
        String body = mvc.perform(get("/api/calendar/public.ics"))
                .andExpect(status().isOk())
                .andExpect(header().string("Content-Type", "text/calendar;charset=UTF-8"))
                .andExpect(header().string("Cache-Control", org.hamcrest.Matchers.containsString("max-age=")))
                .andReturn().getResponse().getContentAsString();
        assertThat(body).contains("SUMMARY:공개 행사")
                .doesNotContain("회원 전용 일정", "달력에 안 나오는 활동", "스터디");
    }

    @Test
    void memberFeedHasMemberScheduleAndOnlyOwnStudySessions() throws Exception {
        String token = create(ME);
        String body = feed(token).andExpect(status().isOk())
                .andExpect(header().string("Content-Type", "text/calendar;charset=UTF-8"))
                .andReturn().getResponse().getContentAsString();
        assertThat(body).contains("SUMMARY:회원 전용 일정", "[내 스터디] 1회차 내 회차")
                .doesNotContain("남의", "대기", "달력에 안 나오는 활동");

        // Another member sees their own study group only.
        String otherBody = feed(create(OTHER)).andReturn().getResponse().getContentAsString();
        assertThat(otherBody).contains("[남의 스터디]").doesNotContain("내 회차");
    }

    @Test
    void externalContestsAreInTheFeedsOnlyWhenAsked() throws Exception {
        var start = java.time.Instant.now().plus(java.time.Duration.ofDays(3));
        var contest = new com.coms.backend.domain.ExternalContest("CTFTIME", "777");
        contest.update("테스트 CTF 2026", start, start.plus(java.time.Duration.ofHours(30)), "https://ctftime.org/event/777/", "CTF", java.time.Instant.now());
        contests.save(contest);

        String plain = mvc.perform(get("/api/calendar/public.ics")).andReturn().getResponse().getContentAsString();
        assertThat(plain).doesNotContain("테스트 CTF 2026");
        String withExternal = mvc.perform(get("/api/calendar/public.ics?external=1")).andReturn().getResponse().getContentAsString();
        assertThat(withExternal).contains("SUMMARY:테스트 CTF 2026", "URL:https://ctftime.org/event/777/");

        String token = create(ME);
        assertThat(feed(token).andReturn().getResponse().getContentAsString()).doesNotContain("테스트 CTF 2026");
        assertThat(mvc.perform(get("/api/calendar/feed/" + token + ".ics?external=1")).andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString()).contains("SUMMARY:테스트 CTF 2026");
    }

    @Test
    void schoolDaysAreInTheFeedsOnlyWhenTheAddressAsks() throws Exception {
        var start = java.time.LocalDate.now().plusDays(3).atStartOfDay(java.time.ZoneId.of("Asia/Seoul")).toInstant();
        var exam = new com.coms.backend.domain.ExternalContest("KWU", "2099-test");
        exam.update("기말시험 테스트", start, start.plus(java.time.Duration.ofDays(1)), "https://www.kw.ac.kr/", "SCHOOL", java.time.Instant.now());
        contests.save(exam);

        String token = create(ME);
        for (String address : java.util.List.of("/api/calendar/public.ics", "/api/calendar/feed/" + token + ".ics")) {
            assertThat(mvc.perform(get(address)).andReturn().getResponse().getContentAsString()).doesNotContain("기말시험 테스트");
            assertThat(mvc.perform(get(address + "?school=1")).andReturn().getResponse().getContentAsString()).contains("SUMMARY:기말시험 테스트");
            assertThat(mvc.perform(get(address + "?external=1")).andReturn().getResponse().getContentAsString()).doesNotContain("기말시험 테스트");
        }
    }

    @Test
    void onlyTheHashIsStoredAndRotateRevokesTheOldAddress() throws Exception {
        String first = create(ME);
        String stored = tokenRepository.findById(members.findByStudentId(ME).orElseThrow().getId()).orElseThrow().getTokenHash();
        assertThat(stored).hasSize(64).isNotEqualTo(first);
        assertThat(first).hasSize(43).matches("[A-Za-z0-9_-]+");

        String second = create(ME);
        assertThat(second).isNotEqualTo(first);
        feed(first).andExpect(status().isNotFound());
        feed(second).andExpect(status().isOk());
        assertThat(tokenRepository.count()).isEqualTo(1L);
    }

    @Test
    void deleteStopsTheFeed() throws Exception {
        String token = create(ME);
        mvc.perform(delete("/api/calendar/feed").header("Origin", ORIGIN).with(user(ME))).andExpect(status().isNoContent());
        feed(token).andExpect(status().isNotFound());
    }

    @Test
    void bannedOrWithdrawnMemberAndUnknownTokenAllGetTheSame404() throws Exception {
        String bannedToken = create(ME);
        String withdrawnToken = create(OTHER);
        banned.ban(ME, "6H");
        members.delete(members.findByStudentId(OTHER).orElseThrow());
        members.flush();

        String unknown = feed("A".repeat(43)).andExpect(status().isNotFound())
                .andReturn().getResponse().getContentAsString();
        String bannedBody = feed(bannedToken).andExpect(status().isNotFound())
                .andReturn().getResponse().getContentAsString();
        String withdrawnBody = feed(withdrawnToken).andExpect(status().isNotFound())
                .andReturn().getResponse().getContentAsString();
        assertThat(bannedBody).isEqualTo(unknown);
        assertThat(withdrawnBody).isEqualTo(unknown);
    }

    @Test
    void oldTokenStaysDeadWhenTheSameStudentIdSignsUpAgain() throws Exception {
        String token = create(ME);
        Long oldId = members.findByStudentId(ME).orElseThrow().getId();
        members.delete(members.findByStudentId(ME).orElseThrow());
        members.flush();
        member(ME);
        assertThat(members.findByStudentId(ME).orElseThrow().getId()).isNotEqualTo(oldId);
        feed(token).andExpect(status().isNotFound());
        // The new member starts with no address and gets their own.
        mvc.perform(get("/api/calendar/feed").with(user(ME))).andExpect(status().isOk())
                .andExpect(org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath("$.active").value(false));
        feed(create(ME)).andExpect(status().isOk());
    }

    @Test
    void adminDeletingTheMemberRemovesTheirToken() throws Exception {
        String token = create(ME);
        adminService.deleteMember(members.findByStudentId(ME).orElseThrow().getId());
        assertThat(tokenRepository.count()).isZero();
        feed(token).andExpect(status().isNotFound());
    }

    @Test
    void studyRoundsCarryTheirTimeAndPlaceAndAMeetingAtTheSameTimeIsListedOnce() throws Exception {
        String token = create(ME);
        StudyGroup group = groups.findAll().stream().filter(g -> "내 스터디".equals(g.getName())).findFirst().orElseThrow();
        StudySession round = sessions.findByGroupIdOrderByRoundNoAsc(group.getId()).get(0);
        round.setStartTime("19:00");
        round.setPlace("새빛관 101, 2층");
        sessions.saveAndFlush(round);
        LocalDate day = round.getDate();
        String date = day.format(java.time.format.DateTimeFormatter.BASIC_ISO_DATE);
        String uid = "UID:study-" + round.getId() + "@coms.kw.ac.kr";

        String body = feed(token).andReturn().getResponse().getContentAsString();
        assertThat(body).contains(uid, "DTSTART;TZID=Asia/Seoul:" + date + "T190000",
                "DTEND;TZID=Asia/Seoul:" + date + "T210000", "LOCATION:새빛관 101\\, 2층");

        com.coms.backend.domain.GroupEvent meeting = new com.coms.backend.domain.GroupEvent();
        meeting.setGroupId(group.getId());
        meeting.setTitle("같은 시각 모임");
        meeting.setStartsAt(day.atTime(19, 0));
        groupEvents.saveAndFlush(meeting);
        assertThat(feed(token).andReturn().getResponse().getContentAsString())
                .contains("같은 시각 모임").doesNotContain(uid);

        meeting.setStartsAt(day.atTime(10, 0));
        groupEvents.saveAndFlush(meeting);
        assertThat(feed(token).andReturn().getResponse().getContentAsString()).contains("같은 시각 모임", uid);

        // A meeting that names another round never hides this one, whatever its time.
        StudySession other = new StudySession();
        other.setGroupId(group.getId());
        other.setRoundNo(round.getRoundNo() + 90);
        other.setDate(day);
        other.setTopic("확정된 회차");
        sessions.saveAndFlush(other);
        meeting.setStartsAt(day.atTime(19, 0));
        meeting.setStudySessionId(other.getId());
        groupEvents.saveAndFlush(meeting);
        assertThat(feed(token).andReturn().getResponse().getContentAsString())
                .contains("같은 시각 모임", uid).doesNotContain("UID:study-" + other.getId() + "@");
    }

    @Test
    void demotedToAssociateTheSameAddressNoLongerListsStudySessions() throws Exception {
        String token = create(ME);
        String before = feed(token).andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        assertThat(before).contains("[내 스터디]");

        Member me = members.findByStudentId(ME).orElseThrow();
        me.setRole(Member.Role.ASSOCIATE);
        members.saveAndFlush(me);

        String after = feed(token).andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        assertThat(after).doesNotContain("[내 스터디]").contains("회원 전용 일정");
    }

    @Test
    void oneOffSchedulesAreLimitedToTheWindowIncludingMultiDayOverlap() throws Exception {
        LocalDate today = LocalDate.now(ZoneId.of("Asia/Seoul"));
        schedule("경계 시작 포함", today.minusDays(30), null);
        schedule("범위 밖 과거", today.minusDays(31), null);
        schedule("과거에서 걸침", today.minusDays(40), today.minusDays(30));
        schedule("과거에서 끝남", today.minusDays(40), today.minusDays(31));
        schedule("경계 끝 포함", today.plusDays(180), null);
        schedule("범위 밖 미래", today.plusDays(181), null);
        schedule("미래로 걸침", today.plusDays(170), today.plusDays(200));
        String body = feed(create(ME)).andReturn().getResponse().getContentAsString();
        assertThat(body).contains("SUMMARY:경계 시작 포함", "SUMMARY:과거에서 걸침", "SUMMARY:경계 끝 포함", "SUMMARY:미래로 걸침")
                .doesNotContain("범위 밖 과거", "과거에서 끝남", "범위 밖 미래");
    }

    @Test
    void personalFeedIsNeverCachedAndPublicFeedIs() throws Exception {
        feed(create(ME)).andExpect(header().string("Cache-Control", org.hamcrest.Matchers.containsString("no-store")))
                .andExpect(header().string("Referrer-Policy", "no-referrer"));
        mvc.perform(get("/api/calendar/public.ics"))
                .andExpect(header().string("Cache-Control", org.hamcrest.Matchers.containsString("public")));
    }

    @Test
    void headRequestsReachBothFeedsWithoutLogin() throws Exception {
        String token = create(ME);
        mvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.head("/api/calendar/public.ics"))
                .andExpect(status().isOk());
        mvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.head("/api/calendar/feed/" + token + ".ics"))
                .andExpect(status().isOk());
    }

    @Test
    void aTokenIsRateLimitedAndPublicHasNoIpLimit() throws Exception {
        String token = create(OTHER);
        for (int i = 0; i < 20; i++) feed(token).andExpect(status().isOk());
        feed(token).andExpect(status().isTooManyRequests());
        for (int i = 0; i < 80; i++) mvc.perform(get("/api/calendar/public.ics")).andExpect(status().isOk());
    }

    @Test
    void addressesInOneIpv6SlashSixtyFourShareTheIpLimit() throws Exception {
        for (int i = 0; i < 300; i++) {
            int n = i;
            mvc.perform(get("/api/calendar/feed/" + "T" + i + "x".repeat(40) + ".ics")
                    .with(r -> { r.setRemoteAddr("2001:db8:0:7::" + Integer.toHexString(n + 1)); return r; }))
                    .andExpect(status().isNotFound());
        }
        mvc.perform(get("/api/calendar/feed/zzz.ics").with(r -> { r.setRemoteAddr("2001:db8:0:7:ffff::1"); return r; }))
                .andExpect(status().isTooManyRequests());
        // Another /64 is unaffected.
        mvc.perform(get("/api/calendar/feed/zzz.ics").with(r -> { r.setRemoteAddr("2001:db8:0:8::1"); return r; }))
                .andExpect(status().isNotFound());
    }

    @Test
    void passwordResetAndForcedLogoutKillTheAddress() throws Exception {
        String first = create(ME);
        adminService.resetPassword(members.findByStudentId(ME).orElseThrow().getId(), "NewPassw0rd!x");
        feed(first).andExpect(status().isNotFound());
        // Settings must not claim a dead address is still subscribed.
        mvc.perform(get("/api/calendar/feed").with(user(ME))).andExpect(status().isOk())
                .andExpect(org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath("$.active").value(false));

        String second = create(ME);
        feed(second).andExpect(status().isOk());
        authService.revokeAllSessions(ME);
        feed(second).andExpect(status().isNotFound());
        // A fresh address works again.
        feed(create(ME)).andExpect(status().isOk());
    }

    @Test
    void lineBreaksInTitlesAndPlacesCannotInjectLinesOrEvents() throws Exception {
        schedule("제목\r\nBEGIN:VEVENT\r\nSUMMARY:가짜", LocalDate.now(ZoneId.of("Asia/Seoul")).plusDays(1), null);
        String body = feed(create(ME)).andReturn().getResponse().getContentAsString();
        assertThat(body.lines().filter(l -> l.equals("BEGIN:VEVENT")).count())
                .isEqualTo(body.lines().filter(l -> l.equals("END:VEVENT")).count());
        assertThat(body.lines().filter(l -> l.equals("SUMMARY:가짜"))).isEmpty();
        assertThat(body).contains("SUMMARY:제목\\nBEGIN:VEVENT\\nSUMMARY:가짜");
    }

    @Test
    void managementEndpointsNeedLoginWhileFeedsNeedNone() throws Exception {
        mvc.perform(get("/api/calendar/feed")).andExpect(status().isUnauthorized());
        mvc.perform(post("/api/calendar/feed").header("Origin", ORIGIN)).andExpect(status().isUnauthorized());
        mvc.perform(delete("/api/calendar/feed").header("Origin", ORIGIN)).andExpect(status().isUnauthorized());
        mvc.perform(get("/api/calendar/public.ics")).andExpect(status().isOk());
        feed("B".repeat(43)).andExpect(status().isNotFound()).andExpect(content().string(""));
        mvc.perform(get("/api/calendar/feed").with(user(ME))).andExpect(status().isOk());
    }

    private void schedule(String title, LocalDate start, LocalDate end) {
        ClubActivity a = new ClubActivity();
        a.setTitle(title);
        a.setCategory("EVENT");
        a.setKind(ClubActivity.Kind.SCHEDULE);
        a.setEventDate(start);
        a.setEndDate(end);
        a.setCreatedBy(ME);
        a.setCreatedAt(LocalDateTime.now());
        a.setUpdatedAt(LocalDateTime.now());
        activities.saveAndFlush(a);
    }

    private org.springframework.test.web.servlet.ResultActions feed(String token) throws Exception {
        return mvc.perform(get("/api/calendar/feed/" + token + ".ics"));
    }

    private String create(String studentId) throws Exception {
        String json = mvc.perform(post("/api/calendar/feed").header("Origin", ORIGIN).with(user(studentId)))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        return JSON.readTree(json).get("token").asText();
    }

    private void member(String studentId) {
        Member m = new Member();
        m.setStudentId(studentId);
        m.setName("회원" + studentId);
        m.setEmail(studentId + "@example.com");
        m.setPassword("unused");
        m.setRole(Member.Role.USER);
        m.setEmailVerified(true);
        members.saveAndFlush(m);
    }

    private void activity(String title, ClubActivity.Kind kind, boolean timeline) {
        ClubActivity a = new ClubActivity();
        a.setTitle(title);
        a.setCategory("EVENT");
        a.setKind(kind);
        a.setEventDate(LocalDate.now(ZoneId.of("Asia/Seoul")).plusDays(3));
        a.setShowOnTimeline(timeline);
        a.setCreatedBy(ME);
        a.setCreatedAt(LocalDateTime.now());
        a.setUpdatedAt(LocalDateTime.now());
        activities.saveAndFlush(a);
    }

    private Long studyGroup(String name, String studentId, StudyGroupMember.Status status, String topic) {
        StudyGroup g = new StudyGroup();
        g.setName(name);
        g.setTerm("2026 2학기");
        g.setStatus(StudyGroup.Status.ACTIVE);
        g.setCreatedBy(studentId);
        g.setLeaderStudentId(studentId);
        g = groups.saveAndFlush(g);
        StudyGroupMember row = new StudyGroupMember();
        row.setGroupId(g.getId());
        row.setStudentId(studentId);
        row.setStatus(status);
        memberships.saveAndFlush(row);
        StudySession s = new StudySession();
        s.setGroupId(g.getId());
        s.setRoundNo(1);
        s.setDate(LocalDate.now(ZoneId.of("Asia/Seoul")).plusDays(5));
        s.setTopic(topic);
        sessions.saveAndFlush(s);
        return g.getId();
    }
}
