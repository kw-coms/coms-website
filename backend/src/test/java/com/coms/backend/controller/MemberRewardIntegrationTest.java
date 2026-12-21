package com.coms.backend.controller;

import com.coms.backend.domain.Member;
import com.coms.backend.repository.MemberRepository;
import com.coms.backend.repository.NotificationRepository;
import com.coms.backend.security.JwtTokenProvider;
import com.coms.backend.service.AdminService;
import com.coms.backend.service.CtfCatalog;
import com.coms.backend.service.JudgeSolveClient;
import com.coms.backend.service.MemberAvatarService;
import com.coms.backend.service.MemberRewardService;
import com.coms.backend.service.StorageService;
import jakarta.servlet.http.Cookie;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import javax.imageio.ImageIO;
import java.awt.Color;
import java.awt.Graphics2D;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.sql.Timestamp;
import java.time.LocalDateTime;
import java.util.List;
import java.util.OptionalInt;

import static org.hamcrest.Matchers.allOf;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.not;
import static org.hamcrest.Matchers.nullValue;
import static org.hamcrest.Matchers.startsWith;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest(properties = {
        "jwt.secret=test-secret-key-with-at-least-32-chars",
        "cors.allowed-origins=https://coms.kw.ac.kr",
        "spring.datasource.url=jdbc:h2:mem:member-reward-test;MODE=PostgreSQL;DB_CLOSE_DELAY=-1",
        "spring.sql.init.schema-locations=classpath:db/migration/V120__club_forms.sql,classpath:db/migration/V121__external_opportunities.sql,classpath:db/migration/V136__opportunity_auto_approval.sql,classpath:db/init/attendance_code_lock.sql,classpath:db/migration/V139__ctf_solves.sql,classpath:db/migration/V142__member_profiles.sql,classpath:db/migration/V158__member_rewards.sql",
        "storage.location=./build/test-uploads/member-rewards"
})
@AutoConfigureMockMvc
@Transactional
class MemberRewardIntegrationTest {
    private static final String ORIGIN = "https://coms.kw.ac.kr";
    private static final String OWNER = "2099000051";
    private static final String OTHER = "2099000052";
    private static final String OFFICER = "2099000053";
    private static final java.nio.file.Path STORAGE = java.nio.file.Path.of("./build/test-uploads/member-rewards");

    @Autowired MockMvc mvc;
    @Autowired MemberRepository members;
    @Autowired NotificationRepository notifications;
    @Autowired JwtTokenProvider tokens;
    @Autowired JdbcClient jdbc;

    private String pid(String studentId) {
        return jdbc.sql("SELECT profile_id FROM members WHERE student_id = :id").param("id", studentId).query(String.class).single();
    }
    @Autowired AdminService admin;
    @Autowired StorageService storage;
    @Autowired MemberAvatarService avatarService;
    @Autowired MemberRewardService rewardService;
    @MockitoBean CtfCatalog catalog;
    @MockitoBean JudgeSolveClient judge;

    Cookie owner;
    Cookie other;
    Cookie officer;

    @BeforeEach void members() {
        when(judge.solvedCount(anyString())).thenReturn(OptionalInt.of(0));
        owner = member(OWNER, "보상 주인", Member.Role.USER);
        other = member(OTHER, "다른 회원", Member.Role.ASSOCIATE);
        officer = member(OFFICER, "운영진", Member.Role.OFFICER);
    }

    /** (명세 변경) Only these 11 are free; the other club art unlocks with attendance, solved problems and other activity. */
    private static final List<String> FREE_BACKGROUNDS = List.of("bg:plain", "bg:grid", "bg:dots",
            "bg:city-night", "bg:sunrise", "bg:wave", "bg:blossom", "bg:snow", "bg:logo-pattern-navy", "bg:campus-plaza-cartoon", "bg:campus-spring");

    @Test void everyFreeBackgroundCanBeEquippedByAnyMember() throws Exception {
        for (String id : FREE_BACKGROUNDS) {
            equip(owner, "[]", id).andExpect(status().isOk()).andExpect(jsonPath("$.background").value(id));
        }
        equip(owner, "[]", "bg:city-nigh").andExpect(status().isBadRequest());
        // (명세 변경) Art that was free before now needs its condition.
        equip(owner, "[]", "bg:desk-night").andExpect(status().isBadRequest());
    }

    @Test void attendanceUnlocksBackgroundsByCount() throws Exception {
        checkIns(5);
        mvc.perform(get("/api/members/me/rewards").cookie(owner))
                .andExpect(jsonPath("$.rewards[?(@.id == 'bg:logo-monument-plaza')].unlocked").value(true))
                .andExpect(jsonPath("$.rewards[?(@.id == 'bg:campus-plaza-snow')].unlocked").value(true))
                .andExpect(jsonPath("$.rewards[?(@.id == 'bg:campus-plaza-sunset')].unlocked").value(false))
                .andExpect(jsonPath("$.rewards[?(@.id == 'bg:campus-plaza-sunset')].progress.current").value(5))
                .andExpect(jsonPath("$.rewards[?(@.id == 'bg:campus-plaza-sunset')].progress.target").value(20));
        equip(owner, "[]", "bg:campus-plaza-snow").andExpect(status().isOk()).andExpect(jsonPath("$.background").value("bg:campus-plaza-snow"));
        equip(owner, "[]", "bg:campus-plaza-sunset").andExpect(status().isBadRequest());
    }

    @Test void solvedAlgorithmProblemsUnlockBackgroundsAndBadges() throws Exception {
        when(judge.solvedCount(OWNER)).thenReturn(OptionalInt.of(30));
        mvc.perform(get("/api/members/me/rewards").cookie(owner))
                .andExpect(jsonPath("$.rewards[?(@.id == 'bg:campus-plaza-pixel')].unlocked").value(true))
                .andExpect(jsonPath("$.rewards[?(@.id == 'bg:desk-night')].unlocked").value(true))
                .andExpect(jsonPath("$.rewards[?(@.id == 'bg:logo-blueprint')].unlocked").value(false))
                .andExpect(jsonPath("$.rewards[?(@.id == 'bg:logo-blueprint')].progress.current").value(30))
                .andExpect(jsonPath("$.rewards[?(@.id == 'bg:logo-blueprint')].progress.target").value(50))
                .andExpect(jsonPath("$.rewards[?(@.id == 'bg:logo-blueprint')].kind").value("ALGO"))
                .andExpect(jsonPath("$.rewards[?(@.id == 'algo-count:10')].unlocked").value(true))
                .andExpect(jsonPath("$.rewards[?(@.id == 'algo-count:10')].artKey").value("badge:algo-count:10"))
                .andExpect(jsonPath("$.rewards[?(@.id == 'algo-count:50')].unlocked").value(false));
        equip(owner, "[\"algo-count:10\"]", "bg:desk-night").andExpect(status().isOk());
        equip(owner, "[]", "bg:logo-blueprint").andExpect(status().isBadRequest());
    }

    @Test void whenTheRunnerIsUnavailableAlgorithmArtIsLockedAndNothingFails() throws Exception {
        // JudgeSolveClient answers "unknown" (no socket, no cached count) rather than throwing.
        when(judge.solvedCount(anyString())).thenReturn(OptionalInt.empty());
        mvc.perform(get("/api/members/me/rewards").cookie(owner)).andExpect(status().isOk())
                .andExpect(jsonPath("$.rewards[?(@.id == 'bg:campus-plaza-pixel')].unlocked").value(false))
                .andExpect(jsonPath("$.rewards[?(@.id == 'algo-count:10')].unlocked").value(false))
                .andExpect(jsonPath("$.rewards[?(@.id == 'bg:topo')].progress.target").value(10));
        mvc.perform(get("/api/members/{id}/profile", pid(OWNER)).cookie(other)).andExpect(status().isOk());
    }

    @Test void aBackgroundThatIsLockedAgainFallsBackToThePlainOneOnTheProfileAndRewardsPage() throws Exception {
        when(judge.solvedCount(OWNER)).thenReturn(OptionalInt.of(30));
        equip(owner, "[]", "bg:desk-night").andExpect(status().isOk());
        mvc.perform(get("/api/members/{id}/profile", pid(OWNER)).cookie(owner)).andExpect(jsonPath("$.background.id").value("bg:desk-night"));
        when(judge.solvedCount(OWNER)).thenReturn(OptionalInt.of(0));
        mvc.perform(get("/api/members/{id}/profile", pid(OWNER)).cookie(owner)).andExpect(status().isOk())
                .andExpect(jsonPath("$.background.id").value("bg:plain"));
        mvc.perform(get("/api/members/me/rewards").cookie(owner)).andExpect(status().isOk())
                .andExpect(jsonPath("$.background").value("bg:plain"));
    }

    @Test void anUnknownRunnerKeepsWhatIsEquippedAndNeverWritesTheFallbackToTheDatabase() throws Exception {
        when(judge.solvedCount(OWNER)).thenReturn(OptionalInt.of(30));
        equip(owner, "[\"algo-count:10\"]", "bg:desk-night").andExpect(status().isOk());
        when(judge.solvedCount(OWNER)).thenReturn(OptionalInt.empty());
        // Unknown is not 0: the algorithm background and badge stay shown, on every read.
        mvc.perform(get("/api/members/{id}/profile", pid(OWNER)).cookie(owner))
                .andExpect(jsonPath("$.background.id").value("bg:desk-night"))
                .andExpect(jsonPath("$.featuredBadges", org.hamcrest.Matchers.contains("algo-count:10")));
        mvc.perform(get("/api/members/me/rewards").cookie(owner)).andExpect(status().isOk())
                .andExpect(jsonPath("$.background").value("bg:desk-night"));
        // Changing only the badges keeps the stored background and does not blank the stored algorithm badge.
        equip(owner, "[\"algo-count:10\",\"attendance:10\"]", null).andExpect(status().isBadRequest());
        equipBody(owner, "{\"featuredBadges\":[\"algo-count:10\"]}").andExpect(status().isOk())
                .andExpect(jsonPath("$.background").value("bg:desk-night"));
        // The runner has no answer: a NEW algorithm-locked item cannot be checked yet.
        equip(owner, "[]", "bg:logo-blueprint").andExpect(status().isServiceUnavailable());
        equip(owner, "[\"algo-count:50\"]", null).andExpect(status().isServiceUnavailable());
        assertEquals("bg:desk-night", jdbc.sql("SELECT background FROM member_profiles WHERE student_id = :id").param("id", OWNER).query(String.class).single());
        // Really below the count, the stored one is hidden but still stored; once the runner is back with the count it shows again.
        when(judge.solvedCount(OWNER)).thenReturn(OptionalInt.of(0));
        equipBody(owner, "{\"featuredBadges\":[]}").andExpect(status().isOk()).andExpect(jsonPath("$.background").value("bg:plain"));
        assertEquals("bg:desk-night", jdbc.sql("SELECT background FROM member_profiles WHERE student_id = :id").param("id", OWNER).query(String.class).single());
        when(judge.solvedCount(OWNER)).thenReturn(OptionalInt.of(30));
        mvc.perform(get("/api/members/{id}/profile", pid(OWNER)).cookie(owner)).andExpect(jsonPath("$.background.id").value("bg:desk-night"));
    }

    private void checkIns(int count) {
        for (int i = 1; i <= count; i++)
            jdbc.sql("INSERT INTO attendance_records (session_id, student_id, member_name, checked_at, status, source) VALUES (:session, :id, '보상 주인', :at, 'PRESENT', 'CODE')")
                    .param("session", 2000 + i).param("id", OWNER).param("at", Timestamp.valueOf(LocalDateTime.of(2026, 5, i, 19, 0))).update();
    }

    @Test void aNewMemberHasOnlyTheFreeBackgroundsAndSeesHowFarEachRewardIs() throws Exception {
        mvc.perform(get("/api/members/me/rewards")).andExpect(status().isUnauthorized());
        mvc.perform(get("/api/members/me/rewards").cookie(owner))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.background").value("bg:plain"))
                .andExpect(jsonPath("$.featuredBadges.length()").value(0))
                .andExpect(jsonPath("$.rewards[?(@.unlocked == true)].id", org.hamcrest.Matchers.containsInAnyOrder(FREE_BACKGROUNDS.toArray())))
                .andExpect(jsonPath("$.rewards[?(@.id == 'attendance:10')].progress.target").value(10))
                .andExpect(jsonPath("$.rewards[?(@.id == 'attendance:10')].progress.current").value(0))
                .andExpect(jsonPath("$.rewards[?(@.id == 'ctf:0')].artKey").value("badge:ctf:bronze"))
                // The CTF catalog stops at Platinum I, so no badge is offered that no challenge could unlock.
                .andExpect(jsonPath("$.rewards[?(@.id == 'ctf:4')]").isEmpty())
                .andExpect(jsonPath("$.rewards[?(@.id == 'bg:aurora')].unlock").value("AUTO"));
        mvc.perform(get("/api/members/{id}/profile", pid(OWNER)).cookie(other))
                .andExpect(jsonPath("$.background.id").value("bg:plain"))
                .andExpect(jsonPath("$.avatar").value(nullValue()))
                .andExpect(jsonPath("$.badges.length()").value(0));
    }

    @Test void activityUnlocksBadgesAndBackgroundsWithTheirDates() throws Exception {
        var gold = new CtfCatalog.Source("web-gold", 9, "골드 문제", "WEB", "ADVANCED", 12, "요약", "설명", "힌트", "COMS{...}", List.of(), "0".repeat(64));
        when(catalog.get(anyString())).thenReturn(null);
        when(catalog.get("web-gold")).thenReturn(gold);
        jdbc.sql("INSERT INTO ctf_solves (student_id, challenge_id, solved_at) VALUES (:id, 'web-gold', :at)")
                .param("id", OWNER).param("at", Timestamp.valueOf("2026-03-01 21:00:00")).update();
        // Seven days in a row of study (one of them the CTF solve's day), then a gap.
        for (int day = 2; day <= 7; day++)
            jdbc.sql("INSERT INTO study_course_progress (student_id, course_id, item_type, item_id, completed_at) VALUES (:id, 'sql', 'CHAPTER', :item, :at)")
                    .param("id", OWNER).param("item", List.of("start", "read", "join", "practice", "analysis", "integrity").get(day - 2))
                    .param("at", Timestamp.valueOf("2026-03-0" + day + " 10:00:00")).update();
        for (int i = 1; i <= 11; i++)
            jdbc.sql("INSERT INTO attendance_records (session_id, student_id, member_name, checked_at, status, source) VALUES (:session, :id, '보상 주인', :at, :status, 'CODE')")
                    .param("session", 1000 + i).param("id", OWNER).param("at", Timestamp.valueOf(LocalDateTime.of(2026, 4, i, 19, 0)))
                    .param("status", i == 5 ? "ABSENT" : "PRESENT").update();

        mvc.perform(get("/api/members/me/rewards").cookie(owner))
                .andExpect(jsonPath("$.rewards[?(@.id == 'ctf:2')].unlocked").value(true))
                .andExpect(jsonPath("$.rewards[?(@.id == 'ctf:2')].unlockedAt").value("2026-03-01T21:00:00"))
                .andExpect(jsonPath("$.rewards[?(@.id == 'ctf:3')].unlocked").value(false))
                .andExpect(jsonPath("$.rewards[?(@.id == 'bg:constellation')].unlocked").value(true))
                .andExpect(jsonPath("$.rewards[?(@.id == 'streak:7')].unlocked").value(true))
                .andExpect(jsonPath("$.rewards[?(@.id == 'streak:7')].unlockedAt").value("2026-03-07T00:00:00"))
                .andExpect(jsonPath("$.rewards[?(@.id == 'streak:30')].progress.current").value(7))
                .andExpect(jsonPath("$.rewards[?(@.id == 'study:sql')].unlocked").value(true))
                .andExpect(jsonPath("$.rewards[?(@.id == 'study-count:3')].progress.current").value(1))
                // An absence is not a check-in: ten of the eleven count, the tenth on 4/11.
                .andExpect(jsonPath("$.rewards[?(@.id == 'attendance:10')].unlocked").value(true))
                .andExpect(jsonPath("$.rewards[?(@.id == 'attendance:10')].unlockedAt").value("2026-04-11T19:00:00"))
                .andExpect(jsonPath("$.rewards[?(@.id == 'bg:topo')].unlocked").value(true))
                .andExpect(jsonPath("$.rewards[?(@.id == 'attendance:30')].progress.current").value(10));

        equip(owner, "[\"attendance:10\",\"ctf:2\"]", "bg:topo").andExpect(status().isOk());
        mvc.perform(get("/api/members/{id}/profile", pid(OWNER)).cookie(owner))
                .andExpect(jsonPath("$.badges[?(@.id == 'attendance:10')].kind").value("ATTENDANCE"))
                .andExpect(jsonPath("$.featuredBadges", org.hamcrest.Matchers.contains("attendance:10", "ctf:2")))
                .andExpect(jsonPath("$.background.id").value("bg:topo"));
        // Attendance is the member's own business: someone else sees neither the badges nor the background it
        // unlocked, even equipped, and the cover falls back to the plain one.
        mvc.perform(get("/api/members/{id}/profile", pid(OWNER)).cookie(other))
                .andExpect(jsonPath("$.badges[?(@.id == 'ctf:2')].label").value("CTF 골드"))
                .andExpect(jsonPath("$.badges[?(@.id == 'ctf:2')].rarity").value("EPIC"))
                .andExpect(jsonPath("$.badges[?(@.id == 'streak:7')].artKey").value("badge:streak:7"))
                .andExpect(jsonPath("$.badges[?(@.kind == 'ATTENDANCE')]").isEmpty())
                .andExpect(jsonPath("$.featuredBadges", org.hamcrest.Matchers.contains("ctf:2")))
                .andExpect(jsonPath("$.background.id").value("bg:plain"));
    }

    @Test void aMemberOnAPublishedHackathonTeamHasTheParticipantBadge() throws Exception {
        Long memberId = members.findByStudentId(OWNER).orElseThrow().getId();
        jdbc.sql("""
                INSERT INTO hackathon_events (title, event_year, semester, theme, introduction, rules, published, open, allow_guest_reviews, results_published)
                VALUES ('봄 해커톤', 2026, 1, '', '', '', TRUE, FALSE, FALSE, FALSE)""").update();
        Long eventId = jdbc.sql("SELECT id FROM hackathon_events WHERE title = '봄 해커톤'").query(Long.class).single();
        jdbc.sql("""
                INSERT INTO hackathon_projects (id, event_id, title, author, description, position, published, version)
                VALUES ('team-one', :event, '작품', '팀', '설명', 1, TRUE, 0)""").param("event", eventId).update();
        jdbc.sql("INSERT INTO hackathon_project_members (project_id, member_id) VALUES ('team-one', :member)").param("member", memberId).update();

        mvc.perform(get("/api/members/me/rewards").cookie(owner))
                .andExpect(jsonPath("$.rewards[?(@.id == 'hackathon:participant')].unlocked").value(true))
                .andExpect(jsonPath("$.rewards[?(@.id == 'bg:blueprint')].unlocked").value(true))
                .andExpect(jsonPath("$.rewards[?(@.id == 'hackathon:winner')].unlocked").value(false));
    }

    @Test void theFirstPlaceTeamOfAnEventWhoseResultsAreOutHasTheWinnerBadge() throws Exception {
        Long memberId = members.findByStudentId(OWNER).orElseThrow().getId();
        Long otherId = members.findByStudentId(OTHER).orElseThrow().getId();
        jdbc.sql("""
                INSERT INTO hackathon_events (title, event_year, semester, theme, introduction, rules, published, open, allow_guest_reviews, results_published)
                VALUES ('가을 해커톤', 2026, 2, '', '', '', TRUE, FALSE, FALSE, TRUE)""").update();
        Long eventId = jdbc.sql("SELECT id FROM hackathon_events WHERE title = '가을 해커톤'").query(Long.class).single();
        int position = 0;
        for (String team : List.of("team-win", "team-second")) {
            jdbc.sql("""
                    INSERT INTO hackathon_projects (id, event_id, title, author, description, position, published, version)
                    VALUES (:id, :event, '작품', '팀', '설명', :position, TRUE, 0)""")
                    .param("id", team).param("event", eventId).param("position", ++position).update();
            int score = team.equals("team-win") ? 18 : 12;
            for (boolean chair : List.of(false, true))
                jdbc.sql("""
                        INSERT INTO hackathon_reviews (event_id, project_id, generation, name, name_key, chair, theme_fit, creativity,
                        technology, completeness, practicality, feedback, created_at)
                        VALUES (:event, :project, 10, :name, :name, :chair, :score, :score, :score, :score, :score, '', CURRENT_TIMESTAMP)""")
                        .param("event", eventId).param("project", team).param("name", chair ? "회장" : "졸업생")
                        .param("chair", chair).param("score", score).update();
        }
        jdbc.sql("INSERT INTO hackathon_project_members (project_id, member_id) VALUES ('team-win', :member)").param("member", memberId).update();
        jdbc.sql("INSERT INTO hackathon_project_members (project_id, member_id) VALUES ('team-second', :member)").param("member", otherId).update();

        mvc.perform(get("/api/members/me/rewards").cookie(owner))
                .andExpect(jsonPath("$.rewards[?(@.id == 'hackathon:winner')].unlocked").value(true));
        mvc.perform(get("/api/members/me/rewards").cookie(other))
                .andExpect(jsonPath("$.rewards[?(@.id == 'hackathon:participant')].unlocked").value(true))
                .andExpect(jsonPath("$.rewards[?(@.id == 'hackathon:winner')].unlocked").value(false));
        // Until the results are out, nobody has won.
        jdbc.sql("UPDATE hackathon_events SET results_published = FALSE WHERE id = :id").param("id", eventId).update();
        mvc.perform(get("/api/members/me/rewards").cookie(owner))
                .andExpect(jsonPath("$.rewards[?(@.id == 'hackathon:winner')].unlocked").value(false));
    }

    @Test void anOldSelfEvaluationDoesNotMakeItsOwnTeamTheWinner() throws Exception {
        Long memberId = members.findByStudentId(OWNER).orElseThrow().getId();
        Long otherId = members.findByStudentId(OTHER).orElseThrow().getId();
        jdbc.sql("""
                INSERT INTO hackathon_events (title, event_year, semester, theme, introduction, rules, published, open, allow_guest_reviews, results_published)
                VALUES ('자기평가 해커톤', 2026, 2, '', '', '', TRUE, FALSE, FALSE, TRUE)""").update();
        Long eventId = jdbc.sql("SELECT id FROM hackathon_events WHERE title = '자기평가 해커톤'").query(Long.class).single();
        int position = 0;
        for (String team : List.of("self-win", "self-second")) {
            jdbc.sql("""
                    INSERT INTO hackathon_projects (id, event_id, title, author, description, position, published, version)
                    VALUES (:id, :event, '작품', '팀', '설명', :position, TRUE, 0)""")
                    .param("id", team).param("event", eventId).param("position", ++position).update();
            int score = team.equals("self-win") ? 12 : 10;
            for (boolean chair : List.of(false, true))
                insertReview(eventId, team, chair ? "회장" : "졸업생", chair, score, null);
        }
        // A row saved before the check existed: a member of self-second scored their own team full marks.
        insertReview(eventId, "self-second", "팀원", false, 20, OTHER);
        jdbc.sql("INSERT INTO hackathon_project_members (project_id, member_id) VALUES ('self-win', :member)").param("member", memberId).update();
        jdbc.sql("INSERT INTO hackathon_project_members (project_id, member_id) VALUES ('self-second', :member)").param("member", otherId).update();

        mvc.perform(get("/api/members/me/rewards").cookie(owner))
                .andExpect(jsonPath("$.rewards[?(@.id == 'hackathon:winner')].unlocked").value(true));
        mvc.perform(get("/api/members/me/rewards").cookie(other))
                .andExpect(jsonPath("$.rewards[?(@.id == 'hackathon:winner')].unlocked").value(false));
        // The row is kept, only left out of the ranking.
        org.assertj.core.api.Assertions.assertThat(jdbc.sql("SELECT COUNT(*) FROM hackathon_reviews WHERE reviewer_student_id = :id")
                .param("id", OTHER).query(Long.class).single()).isEqualTo(1L);
    }

    private void insertReview(Long eventId, String project, String name, boolean chair, int score, String reviewer) {
        jdbc.sql("""
                INSERT INTO hackathon_reviews (event_id, project_id, generation, name, name_key, chair, theme_fit, creativity,
                technology, completeness, practicality, feedback, created_at, reviewer_student_id)
                VALUES (:event, :project, 10, :name, :name, :chair, :score, :score, :score, :score, :score, '', CURRENT_TIMESTAMP, :reviewer)""")
                .param("event", eventId).param("project", project).param("name", name)
                .param("chair", chair).param("score", score).param("reviewer", reviewer).update();
    }

    @Test void aFirstEquipKeepsTheInterestsChosenAtSignup() throws Exception {
        Member member = members.findByStudentId(OWNER).orElseThrow();
        member.setInterests("웹,보안,기타:게임");
        members.saveAndFlush(member);
        equip(owner, "[]", "bg:grid").andExpect(status().isOk());
        mvc.perform(get("/api/members/{id}/profile", pid(OWNER)).cookie(other))
                .andExpect(jsonPath("$.interests", org.hamcrest.Matchers.contains("웹", "보안", "게임")))
                .andExpect(jsonPath("$.background.id").value("bg:grid"));
    }

    @Test void equipTakesOnlyUnlockedRewardsUpToThreeBadgesAndOneBackground() throws Exception {
        equip(owner, "[]", "bg:grid").andExpect(status().isOk()).andExpect(jsonPath("$.background").value("bg:grid"));
        mvc.perform(get("/api/members/{id}/profile", pid(OWNER)).cookie(other))
                .andExpect(jsonPath("$.background.id").value("bg:grid"))
                .andExpect(jsonPath("$.background.artKey").value("bg:grid"));
        // Locked, unknown, a badge as a background, a background as a badge, duplicates and a fourth badge are refused.
        equip(owner, "[]", "bg:aurora").andExpect(status().isBadRequest());
        equip(owner, "[]", "bg:nothing").andExpect(status().isBadRequest());
        equip(owner, "[]", "ctf:0").andExpect(status().isBadRequest());
        equip(owner, "[\"bg:dots\"]", "bg:plain").andExpect(status().isBadRequest());
        equip(owner, "[\"ctf:0\"]", "bg:plain").andExpect(status().isBadRequest());

        Long badge = createReward("BADGE", "교내 대회 금상", "badge:contest:gold");
        List<Long> more = List.of(createReward("BADGE", "은상", "badge:contest:silver"), createReward("BADGE", "동상", "badge:contest:bronze"),
                createReward("BADGE", "특별상", "badge:contest:special"));
        for (Long id : List.of(badge, more.get(0), more.get(1), more.get(2)))
            grant(id, "[\"" + OWNER + "\"]", "2026 교내 대회").andExpect(status().isOk());
        String four = "[\"custom:" + badge + "\",\"custom:" + more.get(0) + "\",\"custom:" + more.get(1) + "\",\"custom:" + more.get(2) + "\"]";
        equip(owner, four, "bg:plain").andExpect(status().isBadRequest());
        equip(owner, "[\"custom:" + badge + "\",\"custom:" + badge + "\"]", "bg:plain").andExpect(status().isBadRequest());
        // A background left out keeps the one equipped before (bg:grid above).
        equip(owner, "[\"custom:" + more.get(2) + "\",\"custom:" + badge + "\"]", null)
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.featuredBadges[0]").value("custom:" + more.get(2)))
                .andExpect(jsonPath("$.background").value("bg:grid"));
        // Someone else holds none of them.
        equip(other, "[\"custom:" + badge + "\"]", "bg:plain").andExpect(status().isBadRequest());
    }

    @Test void eachControlChangesOnlyTheFieldItSends() throws Exception {
        Long badge = createReward("BADGE", "교내 대회 금상", "badge:contest:gold");
        grant(badge, "[\"" + OWNER + "\"]", "2026 교내 대회").andExpect(status().isOk());
        equip(owner, "[\"custom:" + badge + "\"]", "bg:grid").andExpect(status().isOk());
        // The background control leaves the badges out, and the badge control the background: each keeps the other.
        equipBody(owner, "{\"background\":\"bg:dots\"}").andExpect(status().isOk())
                .andExpect(jsonPath("$.featuredBadges", org.hamcrest.Matchers.contains("custom:" + badge)))
                .andExpect(jsonPath("$.background").value("bg:dots"));
        equipBody(owner, "{\"featuredBadges\":[]}").andExpect(status().isOk())
                .andExpect(jsonPath("$.featuredBadges").isEmpty())
                .andExpect(jsonPath("$.background").value("bg:dots"));
        mvc.perform(get("/api/members/me/rewards").cookie(owner))
                .andExpect(jsonPath("$.featuredBadges").isEmpty())
                .andExpect(jsonPath("$.background").value("bg:dots"));
    }

    @Test void onlyOperatorsWhoManageActivitiesMakeGrantAndRevokeRewards() throws Exception {
        String create = "{\"type\":\"BADGE\",\"name\":\"금상\",\"description\":\"\",\"rarity\":\"EPIC\",\"artKey\":\"badge:contest:gold\"}";
        for (Cookie who : List.of(owner, other)) {
            mvc.perform(get("/api/admin/rewards").cookie(who)).andExpect(status().isForbidden());
            mvc.perform(post("/api/admin/rewards").cookie(who).header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON).content(create))
                    .andExpect(status().isForbidden());
        }
        mvc.perform(get("/api/admin/rewards")).andExpect(status().isUnauthorized());
        Long id = createReward("BACKGROUND", "대회 금상 배경", "bg:contest-gold");
        for (Cookie who : List.of(owner, other)) {
            mvc.perform(post("/api/admin/rewards/{id}/grants", id).cookie(who).header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON)
                    .content("{\"studentIds\":[\"" + OWNER + "\"],\"reason\":\"셀프\"}")).andExpect(status().isForbidden());
            mvc.perform(delete("/api/admin/rewards/{id}/grants/{sid}", id, OWNER).cookie(who).header("Origin", ORIGIN)).andExpect(status().isForbidden());
            mvc.perform(delete("/api/admin/rewards/{id}", id).cookie(who).header("Origin", ORIGIN)).andExpect(status().isForbidden());
        }
        // An art key of the other type, an unknown rarity and an empty name are refused.
        for (String bad : List.of("{\"type\":\"BADGE\",\"name\":\"x\",\"rarity\":\"EPIC\",\"artKey\":\"bg:contest-gold\"}",
                "{\"type\":\"BADGE\",\"name\":\"x\",\"rarity\":\"MYTHIC\",\"artKey\":\"badge:contest:gold\"}",
                "{\"type\":\"TITLE\",\"name\":\"x\",\"rarity\":\"EPIC\",\"artKey\":\"badge:contest:gold\"}",
                "{\"type\":\"BADGE\",\"name\":\" \",\"rarity\":\"EPIC\",\"artKey\":\"badge:contest:gold\"}"))
            mvc.perform(post("/api/admin/rewards").cookie(officer).header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON).content(bad))
                    .andExpect(status().isBadRequest());

        grant(id, "[\"" + OWNER + "\",\"2099999999\"]", "2026 봄 해커톤 1위")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.granted[0]").value(OWNER))
                .andExpect(jsonPath("$.unknown[0]").value("2099999999"));
        grant(id, "[\"" + OWNER + "\"]", "").andExpect(jsonPath("$.alreadyHeld[0]").value(OWNER));
        // The member is told only once the grant has committed (MemberRewardCommitTest); this test's transaction never does.
        assertTrue(notifications.findTop30ByRecipientStudentIdOrderByCreatedAtDesc(OWNER).isEmpty());
        mvc.perform(get("/api/admin/rewards").cookie(officer)).andExpect(jsonPath("$[0].holders").value(1));
        mvc.perform(get("/api/admin/rewards/{id}/grants", id).cookie(officer))
                .andExpect(jsonPath("$[0].studentId").value(OWNER))
                .andExpect(jsonPath("$[0].name").value("보상 주인"))
                .andExpect(jsonPath("$[0].reason").value("2026 봄 해커톤 1위"));

        mvc.perform(get("/api/members/me/rewards").cookie(owner))
                .andExpect(jsonPath("$.rewards[?(@.id == 'custom:" + id + "')].unlocked").value(true))
                .andExpect(jsonPath("$.rewards[?(@.id == 'custom:" + id + "')].source").value("2026 봄 해커톤 1위"));
        equip(owner, "[]", "custom:" + id).andExpect(status().isOk());
        mvc.perform(get("/api/members/{id}/profile", pid(OWNER)).cookie(other)).andExpect(jsonPath("$.background.artKey").value("bg:contest-gold"));

        // Revoked: the profile falls back to the plain background on its own.
        mvc.perform(delete("/api/admin/rewards/{id}/grants/{sid}", id, OWNER).cookie(officer).header("Origin", ORIGIN)).andExpect(status().isNoContent());
        mvc.perform(get("/api/members/{id}/profile", pid(OWNER)).cookie(other)).andExpect(jsonPath("$.background.id").value("bg:plain"));
        mvc.perform(delete("/api/admin/rewards/{id}/grants/{sid}", id, OWNER).cookie(officer).header("Origin", ORIGIN)).andExpect(status().isNotFound());
        mvc.perform(delete("/api/admin/rewards/{id}", id).cookie(officer).header("Origin", ORIGIN)).andExpect(status().isNoContent());
        mvc.perform(get("/api/admin/rewards").cookie(officer)).andExpect(jsonPath("$.length()").value(0));
    }

    @Test void uploadedArtIsReencodedAndServedToMembersOnly() throws Exception {
        Long id = createReward("BADGE", "특별상", "badge:contest:special");
        uploadArt(id, new MockMultipartFile("file", "art.png", "image/png", png(300, 200)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.imageUrl", startsWith("/api/rewards/" + id + "/image?v=")));
        mvc.perform(get("/api/rewards/{id}/image", id)).andExpect(status().isUnauthorized());
        byte[] art = mvc.perform(get("/api/rewards/{id}/image", id).cookie(other))
                .andExpect(status().isOk()).andExpect(content().contentType(MediaType.IMAGE_JPEG))
                .andReturn().getResponse().getContentAsByteArray();
        BufferedImage decoded = ImageIO.read(new ByteArrayInputStream(art));
        assertEquals(200, decoded.getWidth());
        assertEquals(200, decoded.getHeight());

        // Revalidation follows the upload, not the reward: the same art is 304, replaced art is sent again.
        String eTag = mvc.perform(get("/api/rewards/{id}/image", id).cookie(other)).andReturn().getResponse().getHeader("ETag");
        mvc.perform(get("/api/rewards/{id}/image", id).cookie(other).header("If-None-Match", eTag)).andExpect(status().isNotModified());
        uploadArt(id, new MockMultipartFile("file", "art.png", "image/png", png(240, 240))).andExpect(status().isOk());
        mvc.perform(get("/api/rewards/{id}/image", id).cookie(other).header("If-None-Match", eTag))
                .andExpect(status().isOk())
                .andExpect(header().string("ETag", org.hamcrest.Matchers.not(eTag)));
    }

    @Test void uploadsDeclaringNoLengthOrMoreThanOnePhotoAreRefusedBeforeTheyAreRead() throws Exception {
        Long id = createReward("BADGE", "특별상", "badge:contest:special");
        // MockMvc sends no Content-Length for a multipart body unless one is set.
        mvc.perform(multipart("/api/members/me/avatar").file(new MockMultipartFile("file", "me.png", "image/png", png(10, 10)))
                .cookie(owner).header("Origin", ORIGIN)).andExpect(status().isLengthRequired());
        mvc.perform(multipart("/api/admin/rewards/{id}/image", id).file(new MockMultipartFile("file", "a.png", "image/png", png(10, 10)))
                .cookie(officer).header("Origin", ORIGIN)).andExpect(status().isLengthRequired());
        byte[] declared = new byte[6 * 1024 * 1024 + 1];
        mvc.perform(multipart("/api/members/me/avatar").file(new MockMultipartFile("file", "me.png", "image/png", png(10, 10)))
                .cookie(owner).header("Origin", ORIGIN).with(r -> { r.setContent(declared); return r; })).andExpect(status().is(413));
        // Art is for operators who manage activities; a member is turned away before the body is read.
        mvc.perform(multipart("/api/admin/rewards/{id}/image", id).file(new MockMultipartFile("file", "a.png", "image/png", png(10, 10)))
                .cookie(owner).header("Origin", ORIGIN).with(r -> { r.setContent(new byte[1024]); return r; })).andExpect(status().isForbidden());
    }

    @Test void filesNoRowPointsAtAreSweptOnceADayOld() throws Exception {
        uploadAvatar(owner, new MockMultipartFile("file", "me.png", "image/png", png(200, 200))).andExpect(status().isOk());
        Long id = createReward("BADGE", "특별상", "badge:contest:special");
        uploadArt(id, new MockMultipartFile("file", "art.png", "image/png", png(100, 100))).andExpect(status().isOk());
        List<String> kept = new java.util.ArrayList<>(jdbc.sql("SELECT small_name FROM member_avatars").query(String.class).list());
        kept.addAll(jdbc.sql("SELECT large_name FROM member_avatars").query(String.class).list());
        kept.addAll(jdbc.sql("SELECT image_name FROM custom_rewards").query(String.class).list());
        String orphanPhoto = storage.storeBytes(png(10, 10), "jpg", "avatar-");
        String orphanArt = storage.storeBytes(png(10, 10), "jpg", "reward-");
        String fresh = storage.storeBytes(png(10, 10), "jpg", "avatar-");
        java.nio.file.attribute.FileTime old = java.nio.file.attribute.FileTime.from(java.time.Instant.now().minus(java.time.Duration.ofDays(2)));
        for (String name : List.of(orphanPhoto, orphanArt, kept.get(0), kept.get(1), kept.get(2)))
            java.nio.file.Files.setLastModifiedTime(STORAGE.resolve(name), old);

        avatarService.sweepOrphanFiles();
        rewardService.sweepOrphanFiles();

        assertTrue(java.nio.file.Files.notExists(STORAGE.resolve(orphanPhoto)));
        assertTrue(java.nio.file.Files.notExists(STORAGE.resolve(orphanArt)));
        for (String name : kept) assertTrue(java.nio.file.Files.exists(STORAGE.resolve(name)), name);
        assertTrue(java.nio.file.Files.exists(STORAGE.resolve(fresh)), "a file younger than a day may still be committing");
        storage.delete(fresh);
    }

    @Test void aPhotoIsCroppedToTwoSquaresReplacedRemovedAndValidated() throws Exception {
        mvc.perform(multipart("/api/members/me/avatar").file(new MockMultipartFile("file", "me.png", "image/png", png(800, 500))).header("Origin", ORIGIN)
                        .with(r -> { r.setContent(new byte[1024]); return r; }))
                .andExpect(status().isUnauthorized());
        uploadAvatar(owner, new MockMultipartFile("file", "me.png", "image/png", png(800, 500)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.small", containsString("size=96")))
                .andExpect(jsonPath("$.large", containsString("size=400")));
        String large = com.jayway.jsonpath.JsonPath.read(mvc.perform(get("/api/members/{id}/profile", pid(OWNER)).cookie(other))
                .andExpect(jsonPath("$.avatar.small", startsWith("/api/members/" + pid(OWNER) + "/avatar?v=")))
                .andReturn().getResponse().getContentAsString(), "$.avatar.large");
        for (int[] size : new int[][]{{96, 96}, {400, 400}}) {
            byte[] jpeg = mvc.perform(get("/api/members/{id}/avatar", pid(OWNER)).param("size", String.valueOf(size[0])).cookie(other))
                    .andExpect(status().isOk()).andExpect(content().contentType(MediaType.IMAGE_JPEG))
                    .andReturn().getResponse().getContentAsByteArray();
            BufferedImage decoded = ImageIO.read(new ByteArrayInputStream(jpeg));
            assertEquals(size[1], decoded.getWidth());
            assertEquals(size[1], decoded.getHeight());
        }
        mvc.perform(get("/api/members/{id}/avatar", pid(OWNER))).andExpect(status().isUnauthorized());
        // Only the versioned address (what the profile hands out) is cached for a year; a bare or stale one is revalidated.
        mvc.perform(get(large).cookie(other)).andExpect(status().isOk())
                .andExpect(header().string("Cache-Control", allOf(containsString("private"), containsString("max-age=31536000"), containsString("immutable"))));
        mvc.perform(get("/api/members/{id}/avatar", pid(OWNER)).cookie(other)).andExpect(status().isOk())
                .andExpect(header().string("Cache-Control", allOf(containsString("no-cache"), containsString("private"), not(containsString("immutable")))));
        mvc.perform(get("/api/members/{id}/avatar", pid(OWNER)).param("v", "1").cookie(other)).andExpect(status().isOk())
                .andExpect(header().string("Cache-Control", not(containsString("immutable"))));

        // Replacing gives a new address, so no browser keeps the old photo.
        String replaced = com.jayway.jsonpath.JsonPath.read(uploadAvatar(owner, new MockMultipartFile("file", "me.png", "image/png", png(400, 400)))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString(), "$.large");
        assertTrue(!replaced.equals(large));

        // A GIF, a file whose bytes are not an image, an empty file and a file over 5MB are refused.
        uploadAvatar(owner, new MockMultipartFile("file", "a.gif", "image/gif", "GIF89a....".getBytes())).andExpect(status().isBadRequest());
        uploadAvatar(owner, new MockMultipartFile("file", "a.png", "image/png", "<svg onload=alert(1)>".getBytes())).andExpect(status().isBadRequest());
        uploadAvatar(owner, new MockMultipartFile("file", "a.png", "image/png", new byte[0])).andExpect(status().isBadRequest());
        byte[] big = new byte[5 * 1024 * 1024 + 1];
        System.arraycopy(png(10, 10), 0, big, 0, png(10, 10).length);
        uploadAvatar(owner, new MockMultipartFile("file", "big.png", "image/png", big)).andExpect(status().isBadRequest());

        mvc.perform(delete("/api/members/me/avatar").cookie(owner).header("Origin", ORIGIN)).andExpect(status().isNoContent());
        mvc.perform(get("/api/members/{id}/profile", pid(OWNER)).cookie(other)).andExpect(jsonPath("$.avatar").value(nullValue()));
        mvc.perform(get("/api/members/{id}/avatar", pid(OWNER)).cookie(other)).andExpect(status().isNotFound());
    }

    @Test void withdrawalRemovesThePhotoAndHeldRewards() throws Exception {
        uploadAvatar(owner, new MockMultipartFile("file", "me.png", "image/png", png(200, 200))).andExpect(status().isOk());
        Long id = createReward("BADGE", "금상", "badge:contest:gold");
        grant(id, "[\"" + OWNER + "\",\"" + OTHER + "\"]", "").andExpect(status().isOk());

        admin.deleteByStudentId(OWNER);
        members.flush();

        assertEquals(0L, jdbc.sql("SELECT COUNT(*) FROM member_avatars WHERE student_id = :id").param("id", OWNER).query(Long.class).single());
        assertEquals(0L, jdbc.sql("SELECT COUNT(*) FROM reward_grants WHERE student_id = :id").param("id", OWNER).query(Long.class).single());
        assertEquals(1L, jdbc.sql("SELECT COUNT(*) FROM reward_grants WHERE student_id = :id").param("id", OTHER).query(Long.class).single());
        assertEquals(1L, jdbc.sql("SELECT COUNT(*) FROM custom_rewards").query(Long.class).single());
    }

    private Long createReward(String type, String name, String artKey) throws Exception {
        String json = mvc.perform(post("/api/admin/rewards").cookie(officer).header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"type\":\"" + type + "\",\"name\":\"" + name + "\",\"description\":\"대회 상\",\"rarity\":\"EPIC\",\"artKey\":\"" + artKey + "\"}"))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        return ((Number) com.jayway.jsonpath.JsonPath.read(json, "$.id")).longValue();
    }

    private ResultActions grant(Long id, String studentIds, String reason) throws Exception {
        return mvc.perform(post("/api/admin/rewards/{id}/grants", id).cookie(officer).header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON)
                .content("{\"studentIds\":" + studentIds + ",\"reason\":\"" + reason + "\"}"));
    }

    private ResultActions equip(Cookie who, String featured, String background) throws Exception {
        return equipBody(who, "{\"featuredBadges\":" + featured + ",\"background\":" + (background == null ? "null" : "\"" + background + "\"") + "}");
    }

    private ResultActions equipBody(Cookie who, String json) throws Exception {
        return mvc.perform(put("/api/members/me/rewards/equip").cookie(who).header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON).content(json));
    }

    // MockMvc does not compute a multipart Content-Length; a browser always sends one, and the upload filter needs it.
    private ResultActions uploadAvatar(Cookie who, MockMultipartFile file) throws Exception {
        return mvc.perform(multipart("/api/members/me/avatar").file(file).cookie(who).header("Origin", ORIGIN)
                .with(r -> { r.setContent(new byte[1024]); return r; }));
    }

    private ResultActions uploadArt(Long id, MockMultipartFile file) throws Exception {
        return mvc.perform(multipart("/api/admin/rewards/{id}/image", id).file(file).cookie(officer).header("Origin", ORIGIN)
                .with(r -> { r.setContent(new byte[1024]); return r; }));
    }

    private static byte[] png(int width, int height) throws Exception {
        BufferedImage image = new BufferedImage(width, height, BufferedImage.TYPE_INT_ARGB);
        Graphics2D g = image.createGraphics();
        g.setColor(Color.ORANGE);
        g.fillRect(0, 0, width / 2, height);
        g.dispose();
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        ImageIO.write(image, "png", out);
        return out.toByteArray();
    }

    private Cookie member(String studentId, String name, Member.Role role) {
        Member member = new Member();
        member.setStudentId(studentId);
        member.setName(name);
        member.setEmail(studentId + "@example.invalid");
        member.setPassword("unused");
        member.setRole(role);
        member.setEmailVerified(true);
        members.saveAndFlush(member);
        return new Cookie("token", tokens.generateToken(studentId, 0));
    }

    @Test void theRunnerIsAskedOutsideAnyTransactionAndNeverForAMadeUpId() throws Exception {
        // The test itself runs in a transaction; the runner call must suspend it, so no DB connection waits on the runner.
        when(judge.solvedCount(anyString())).thenAnswer(call -> {
            assertFalse(TransactionSynchronizationManager.isActualTransactionActive());
            return OptionalInt.of(3);
        });
        mvc.perform(get("/api/members/" + pid(OTHER) + "/profile").cookie(owner)).andExpect(status().isOk());
        verify(judge).solvedCount(OTHER);
        mvc.perform(get("/api/members/2099999998/profile").cookie(owner)).andExpect(status().isNotFound());
        verify(judge, never()).solvedCount("2099999998");
    }

    @Test void algorithmSolvesGoOutAsTheRunnerWroteThemNotAsAJsonNodeBean() throws Exception {
        // The runner answer is a Jackson 2 tree; Spring MVC (Jackson 3) once wrote its getters instead ({"array":false,...}).
        com.fasterxml.jackson.databind.JsonNode runner = new com.fasterxml.jackson.databind.ObjectMapper().readTree(
                "{\"solved\":[1000,1001,\"x\"],\"recent\":[{\"number\":1001,\"at\":1765000000000},{\"number\":\"bad\",\"at\":1}]}");
        when(judge.memberSolves(OWNER, OTHER)).thenReturn(java.util.Optional.of(runner));
        mvc.perform(get("/api/members/{id}/algorithm-solves", pid(OTHER)).cookie(owner))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.solved.length()").value(2))
                .andExpect(jsonPath("$.solved[0]").value(1000))
                .andExpect(jsonPath("$.solved[1]").value(1001))
                .andExpect(jsonPath("$.recent.length()").value(1))
                .andExpect(jsonPath("$.recent[0].number").value(1001))
                .andExpect(jsonPath("$.recent[0].at").value(1765000000000L))
                .andExpect(jsonPath("$.nodeType").doesNotExist())
                .andExpect(jsonPath("$.array").doesNotExist());
        when(judge.memberSolves(OWNER, OTHER)).thenReturn(java.util.Optional.empty());
        mvc.perform(get("/api/members/{id}/algorithm-solves", pid(OTHER)).cookie(owner)).andExpect(status().isServiceUnavailable());
    }
}
