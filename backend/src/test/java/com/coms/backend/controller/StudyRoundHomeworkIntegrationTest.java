package com.coms.backend.controller;

import com.coms.backend.domain.*;
import com.coms.backend.repository.*;
import com.coms.backend.security.JwtTokenProvider;
import com.coms.backend.service.AdminService;
import com.coms.backend.service.BannedStudentService;
import com.coms.backend.service.StudyHomeworkService;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import jakarta.persistence.EntityManager;
import jakarta.servlet.http.Cookie;
import org.hibernate.SessionFactory;
import org.hibernate.stat.Statistics;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.transaction.annotation.Transactional;

import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.nullValue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest(properties = {
        "jwt.secret=test-secret-key-with-at-least-32-chars",
        "cors.allowed-origins=https://coms.kw.ac.kr",
        "spring.jpa.properties.hibernate.generate_statistics=true",
        "spring.datasource.url=jdbc:h2:mem:study-round-homework-test;MODE=PostgreSQL;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1",
        "storage.location=./build/test-uploads/study-round-homework"
})
@AutoConfigureMockMvc
@Transactional
class StudyRoundHomeworkIntegrationTest {
    private static final String ORIGIN = "https://coms.kw.ac.kr";
    private static final String LEADER = "2026122401";
    private static final String MEMBER = "2026122402";
    private static final String OTHER_MEMBER = "2026122403";
    private static final String OFFICER = "2026122404";
    private static final String OUTSIDER = "2026122405";
    private static final String PENDING = "2026122406";
    private static final String REMOVED = "2026122407";
    private static final String ADMIN = "2026122408";
    private static final String HOMEWORK = "연습 문제 3개";

    @Autowired MockMvc mvc;
    @Autowired JwtTokenProvider tokens;
    @Autowired MemberRepository members;
    @Autowired StudyGroupRepository groups;
    @Autowired StudyGroupMemberRepository memberships;
    @Autowired StudySessionRepository rounds;
    @Autowired StudyHomeworkSubmissionRepository submissions;
    @Autowired GroupEventRepository events;
    @Autowired ArchiveFileRepository files;
    @Autowired NotificationRepository notifications;
    @Autowired StudyHomeworkService homework;
    @Autowired BannedStudentService bans;
    @Autowired AdminService admin;
    @Autowired EntityManager em;
    private final ObjectMapper json = new ObjectMapper();
    private final LocalDateTime now = LocalDateTime.now(ZoneId.of("Asia/Seoul")).withNano(0);
    private final LocalDate day = now.toLocalDate().plusDays(3);
    private long groupId;

    @BeforeEach void setUp() {
        for (String id : List.of(LEADER, MEMBER, OTHER_MEMBER, OUTSIDER, PENDING, REMOVED)) save(id, Member.Role.USER);
        save(OFFICER, Member.Role.OFFICER);
        save(ADMIN, Member.Role.ADMIN);
        groupId = group("자료구조", StudyGroup.Kind.STUDY, LEADER);
        join(groupId, MEMBER, StudyGroupMember.Status.APPROVED);
        join(groupId, OTHER_MEMBER, StudyGroupMember.Status.APPROVED);
        join(groupId, PENDING, StudyGroupMember.Status.PENDING);
        join(groupId, REMOVED, StudyGroupMember.Status.REMOVED);
    }

    // ---- the round form

    @Test void aRoundCarriesTimePlaceLinksAndHomeworkAndAnOldPayloadKeepsThem() throws Exception {
        ObjectNode full = round().put("startTime", "19:30").put("place", " 공학관 101호 ").put("homework", " " + HOMEWORK + " ").put("homeworkDueAt", due(5));
        full.putArray("links").add(link(" 강의 ", " https://example.com/a?b=1 ")).add(json.createObjectNode().put("url", "https://example.com/자료"));
        JsonNode made = body(send(post(path()), LEADER, full).andExpect(status().isCreated()));
        assertThat(made.get("startTime").asText()).isEqualTo("19:30");
        assertThat(made.get("place").asText()).isEqualTo("공학관 101호");
        assertThat(made.get("links").toString()).isEqualTo("[{\"label\":\"강의\",\"url\":\"https://example.com/a?b=1\"},{\"label\":\"\",\"url\":\"https://example.com/자료\"}]");
        assertThat(made.get("homework").asText()).isEqualTo(HOMEWORK);
        assertThat(made.get("homeworkDueAt").asText()).isEqualTo(due(5));
        assertThat(made.get("homeworkDoneCount").asInt()).isZero();
        assertThat(made.get("homeworkTotal").asInt()).isEqualTo(2);
        assertThat(made.get("myHomework").isNull()).isTrue();
        long id = made.get("id").asLong();
        assertThat(read(id, LEADER)).isEqualTo(made); // the version it answered with is the stored one

        ObjectNode old = round().put("topic", "바뀐 주제").put("version", made.get("version").asLong());
        JsonNode kept = body(send(put(path(id)), LEADER, old).andExpect(status().isOk()));
        for (String field : List.of("startTime", "place", "links", "homework", "homeworkDueAt")) assertThat(kept.get(field)).as(field).isEqualTo(made.get(field));
        assertThat(kept.get("topic").asText()).isEqualTo("바뀐 주제");
        send(put(path(id)), LEADER, old).andExpect(status().isConflict());

        ObjectNode noDue = round().put("version", kept.get("version").asLong()).put("clearHomeworkDue", true);
        JsonNode open = body(send(put(path(id)), LEADER, noDue).andExpect(status().isOk()));
        assertThat(open.get("homework").asText()).isEqualTo(HOMEWORK);
        assertThat(open.get("homeworkDueAt").isNull()).isTrue();

        ObjectNode clear = round().put("version", open.get("version").asLong()).put("startTime", "").put("place", " ").put("homework", "").put("homeworkDueAt", due(5));
        clear.putArray("links");
        JsonNode cleared = body(send(put(path(id)), LEADER, clear).andExpect(status().isOk()));
        for (String field : List.of("startTime", "place", "homework", "homeworkDueAt")) assertThat(cleared.get(field).isNull()).as(field).isTrue();
        assertThat(cleared.get("links")).isEmpty();
        assertThat(cleared.get("homeworkTotal").asInt()).isZero();
        assertThat(read(id, LEADER)).isEqualTo(cleared);
    }

    @ParameterizedTest
    @ValueSource(strings = {"http://example.com", "javascript:alert(1)", "https://user:secret@example.com", "https://user@example.com", "//example.com", "https://", "",
            "https://example.com/a b", "https://example.com/\u0000", "https://example.com/\u202Egpj.exe", "example.com"})
    void aLinkMustBeAPlainHttpsAddress(String url) throws Exception {
        ObjectNode write = round();
        write.putArray("links").add(link("자료", url));
        send(post(path()), LEADER, write).andExpect(status().isBadRequest());
        assertThat(rounds.findByGroupIdOrderByRoundNoAsc(groupId)).isEmpty();
    }

    @Test void linksAndTextsAreLimited() throws Exception {
        ObjectNode ten = round();
        for (int i = 0; i < 10; i++) ten.withArray("links").add(link("👩\u200D💻 " + i, "https://example.com/" + i));
        send(post(path()), LEADER, ten).andExpect(status().isCreated()).andExpect(jsonPath("$.links.length()").value(10)).andExpect(jsonPath("$.links[9].url").value("https://example.com/9"));
        ten.withArray("links").add(link("", "https://example.com/11"));
        send(post(path()), LEADER, ten).andExpect(status().isBadRequest());
        ObjectNode nothing = round();
        nothing.putArray("links").addNull();
        send(post(path()), LEADER, nothing).andExpect(status().isBadRequest());
        for (ObjectNode bad : List.of(withLink("가".repeat(121), "https://example.com"), withLink("줄\n바꿈", "https://example.com"), withLink("이름\u202E", "https://example.com"),
                withLink("", "https://example.com/" + "a".repeat(481)), round().put("startTime", "24:00"), round().put("startTime", "9:00"), round().put("place", "가".repeat(201)),
                round().put("place", "방\u0000"), round().put("homework", "과제\u0000"), round().put("homework", "가".repeat(5001)), round().put("homeworkDueAt", due(1)),
                round().put("homework", "과제").put("homeworkDueAt", "내일"))) {
            send(post(path()), LEADER, bad).andExpect(status().isBadRequest());
        }
    }

    @Test void onlyWhoeverMayEditARoundMayDeleteItAndMaterialsStay() throws Exception {
        long id = homeworkRound(due(1));
        done(id, MEMBER, "메모").andExpect(status().isNoContent());
        long file = material(MEMBER, id);
        for (String who : List.of(MEMBER, OUTSIDER, PENDING, REMOVED)) send(delete(path(id)), who, null).andExpect(status().isForbidden());
        send(delete(path(id) + "0"), LEADER, null).andExpect(status().isNotFound());
        send(delete(path(id)), LEADER, null).andExpect(status().isNoContent());
        send(get(path(id)), LEADER, null).andExpect(status().isNotFound());
        assertThat(submissions.findBySessionIdIn(List.of(id))).isEmpty();
        ArchiveFile kept = files.findById(file).orElseThrow();
        assertThat(kept.getStudyGroupId()).isEqualTo(groupId);
        assertThat(kept.getStudySessionId()).isNull();
        // an activity officer may edit rounds, so may delete them too
        send(delete(path(homeworkRound(null))), OFFICER, null).andExpect(status().isNoContent());
    }

    @Test void aRoundWithAttendanceOrAConfirmedMeetingOrInAnEndedStudyIsNotDeleted() throws Exception {
        long checked = body(send(post(path()), LEADER, round().put("date", now.toLocalDate().toString())).andExpect(status().isCreated())).get("id").asLong();
        send(post(path(checked) + "/attendance/open"), LEADER, json.createObjectNode().put("minutes", 5)).andExpect(status().isOk());
        send(post(path(checked) + "/attendance/close"), LEADER, null).andExpect(status().isOk());
        send(delete(path(checked)), LEADER, null).andExpect(status().isConflict());
        long tied = homeworkRound(due(1));
        tie(tied);
        send(delete(path(tied)), LEADER, null).andExpect(status().isConflict());
        send(delete(path(tied)), OFFICER, null).andExpect(status().isNotFound());
        long plain = homeworkRound(null);
        setStatus(StudyGroup.Status.ENDED);
        send(delete(path(plain)), LEADER, null).andExpect(status().isConflict());
        assertThat(rounds.findByGroupIdOrderByRoundNoAsc(groupId)).hasSize(3);
    }

    @Test void aConfirmedMeetingAndItsRoundShareTimeAndPlace() throws Exception {
        String base = "/api/study-groups/" + groupId;
        ObjectNode poll = json.createObjectNode().put("title", "다음 모임").put("startMinute", 540).put("endMinute", 720);
        poll.putArray("dates").add(day.toString());
        long pollId = body(send(post(base + "/polls"), LEADER, poll).andExpect(status().isCreated())).get("poll").get("id").asLong();
        send(post(base + "/polls/" + pollId + "/confirm"), LEADER, json.createObjectNode().put("date", day.toString()).put("startMinute", 540).put("place", "동아리방")).andExpect(status().isCreated());
        JsonNode round = body(send(get(path()), MEMBER, null)).get(0);
        assertThat(round.get("startTime").asText()).isEqualTo("09:00");
        assertThat(round.get("place").asText()).isEqualTo("동아리방");
        assertThat(messages(MEMBER)).filteredOn(m -> !m.contains("투표")).singleElement().asString().contains("다음 모임이 정해졌습니다"); // one meeting, one notice

        long id = round.get("id").asLong();
        ObjectNode moved = round().put("version", round.get("version").asLong()).put("startTime", "18:00").put("place", "공학관");
        JsonNode after = body(send(put(path(id)), LEADER, moved).andExpect(status().isOk()));
        send(get(base + "/events"), MEMBER, null).andExpect(jsonPath("$[0].startsAt").value(day + "T18:00:00")).andExpect(jsonPath("$[0].place").value("공학관"));
        ObjectNode noTime = round().put("version", after.get("version").asLong()).put("startTime", "");
        send(put(path(id)), LEADER, noTime).andExpect(status().isOk()).andExpect(jsonPath("$.startTime").value("18:00"));
        send(get(base + "/events"), MEMBER, null).andExpect(jsonPath("$[0].startsAt").value(day + "T18:00:00"));

        // A round confirmed by an older server has no place of its own; a page from before the update, which sends none, keeps the meeting's.
        StudySession old = rounds.findById(id).orElseThrow();
        old.setPlace(null);
        long version = rounds.saveAndFlush(old).getVersion();
        send(put(path(id)), LEADER, round().put("version", version).put("topic", "큐")).andExpect(status().isOk());
        send(get(base + "/events"), MEMBER, null).andExpect(jsonPath("$[0].place").value("공학관"));
    }

    // ---- homework

    @Test void doneKeepsTheFirstTimeChangesTheNoteAndCanBeTakenBack() throws Exception {
        long id = homeworkRound(due(1));
        done(id, MEMBER, " https://example.com/풀이 ").andExpect(status().isNoContent()).andExpect(content().string(""));
        JsonNode first = read(id, MEMBER);
        assertThat(first.get("homeworkDoneCount").asInt()).isEqualTo(1);
        assertThat(first.get("homeworkTotal").asInt()).isEqualTo(2);
        assertThat(first.get("myHomework").get("note").asText()).isEqualTo("https://example.com/풀이");
        assertThat(first.get("myHomework").get("late").asBoolean()).isFalse();
        // The deadline passes before the note is corrected: still on time, because the first completion counts.
        StudyHomeworkSubmission row = submissions.findBySessionIdAndStudentId(id, MEMBER).orElseThrow();
        LocalDateTime firstTime = row.getDoneAt();
        rounds.findById(id).orElseThrow().setHomework(HOMEWORK, firstTime);
        // 완료 pressed in another tab brings no note and leaves this one.
        done(id, MEMBER, null).andExpect(status().isNoContent());
        assertThat(read(id, MEMBER).get("myHomework").get("note").asText()).isEqualTo("https://example.com/풀이");
        done(id, MEMBER, "https://example.com/\u202Efdp.exe").andExpect(status().isNoContent());
        assertThat(read(id, MEMBER).get("myHomework").get("note").asText()).isEqualTo("https://example.com/fdp.exe");
        done(id, MEMBER, "").andExpect(status().isNoContent());
        JsonNode again = read(id, MEMBER).get("myHomework");
        assertThat(again.get("note").isNull()).isTrue();
        assertThat(LocalDateTime.parse(again.get("doneAt").asText())).isEqualTo(firstTime);
        assertThat(again.get("late").asBoolean()).isFalse();
        send(delete(mine(id)), MEMBER, null).andExpect(status().isNoContent());
        send(delete(mine(id)), MEMBER, null).andExpect(status().isNoContent());
        assertThat(read(id, MEMBER).get("myHomework").isNull()).isTrue();
        assertThat(read(id, MEMBER).get("homeworkDoneCount").asInt()).isZero();
        done(id, MEMBER, "가".repeat(1001)).andExpect(status().isBadRequest());
        done(id, MEMBER, "널\u0000").andExpect(status().isBadRequest());
        send(put(mine(id)), MEMBER, json.createObjectNode()).andExpect(status().isNoContent());
    }

    @Test void homeworkHandedInAfterTheDeadlineIsLate() throws Exception {
        long id = homeworkRound(now.minusMinutes(5).toString());
        done(id, MEMBER, null).andExpect(status().isNoContent());
        assertThat(read(id, MEMBER).get("myHomework").get("late").asBoolean()).isTrue();
        send(get(path(id) + "/homework"), LEADER, null).andExpect(jsonPath("$[0].late").value(true)).andExpect(jsonPath("$[1].late").value(false));
    }

    @Test void aNoteReachesItsAuthorAndTheCurrentLeaderOnly() throws Exception {
        long id = homeworkRound(due(1));
        String secret = "비공개 메모";
        done(id, MEMBER, secret).andExpect(status().isNoContent());
        JsonNode rows = body(send(get(path(id) + "/homework"), LEADER, null).andExpect(status().isOk()));
        assertThat(rows).hasSize(2);
        assertThat(rows.get(0).properties().stream().map(java.util.Map.Entry::getKey)).containsExactly("profileId", "name", "generation", "note", "doneAt", "late");
        assertThat(rows.get(0).get("name").asText()).isEqualTo(MEMBER);
        assertThat(rows.get(0).get("note").asText()).isEqualTo(secret);
        assertThat(rows.get(1).get("name").asText()).isEqualTo(OTHER_MEMBER);
        assertThat(rows.get(1).get("doneAt").isNull()).isTrue();

        for (String who : List.of(OTHER_MEMBER, OFFICER, ADMIN, MEMBER, OUTSIDER, PENDING, REMOVED)) send(get(path(id) + "/homework"), who, null).andExpect(status().isForbidden());
        mvc.perform(get(path(id) + "/homework")).andExpect(status().isUnauthorized());
        for (String who : List.of(OTHER_MEMBER, OFFICER, ADMIN, LEADER)) {
            for (String url : List.of(path(), path(id))) {
                String seen = send(get(url), who, null).andExpect(status().isOk()).andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8);
                assertThat(seen).doesNotContain(secret).contains("\"homeworkDoneCount\":1").contains("\"myHomework\":null");
            }
        }

        send(put("/api/study-groups/" + groupId + "/leader"), ADMIN, json.createObjectNode().put("studentId", OTHER_MEMBER)).andExpect(status().isOk());
        send(get(path(id) + "/homework"), LEADER, null).andExpect(status().isForbidden());
        // the former leader is now a member with homework to do, and the new one is not
        assertThat(body(send(get(path(id) + "/homework"), OTHER_MEMBER, null).andExpect(status().isOk())).findValuesAsText("name")).containsExactly(LEADER, MEMBER);
    }

    @Test void onlyApprovedMembersMarkHomeworkAndALowerRankLosesIt() throws Exception {
        long id = homeworkRound(due(1));
        for (String who : List.of(OFFICER, ADMIN, OUTSIDER, PENDING, REMOVED)) {
            done(id, who, "x").andExpect(status().isForbidden());
            send(delete(mine(id)), who, null).andExpect(status().isForbidden());
        }
        mvc.perform(put(mine(id)).header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON).content("{}")).andExpect(status().isUnauthorized());
        assertThat(submissions.findBySessionIdIn(List.of(id))).isEmpty();
        done(id, MEMBER, "x").andExpect(status().isNoContent());
        rank(MEMBER, Member.Role.ASSOCIATE);
        done(id, MEMBER, "y").andExpect(status().isForbidden());
        send(delete(mine(id)), MEMBER, null).andExpect(status().isForbidden());
        rank(LEADER, Member.Role.ASSOCIATE);
        send(get(path(id) + "/homework"), LEADER, null).andExpect(status().isForbidden());
        send(delete(path(id)), LEADER, null).andExpect(status().isForbidden());
        rank(MEMBER, Member.Role.USER);
        bans.ban(MEMBER, "6H");
        done(id, MEMBER, "z").andExpect(status().isUnauthorized());
    }

    @Test void aRoundTiedToAConfirmedMeetingIsNotFoundForAnOfficerOutsideTheRoom() throws Exception {
        long id = homeworkRound(due(1));
        tie(id);
        for (String who : List.of(OFFICER, ADMIN)) {
            done(id, who, "x").andExpect(status().isNotFound());
            send(delete(mine(id)), who, null).andExpect(status().isNotFound());
            send(get(path(id) + "/homework"), who, null).andExpect(status().isNotFound());
            send(delete(path(id)), who, null).andExpect(status().isNotFound());
        }
        // a stranger gets the same answer for every id, so nothing tells a tied round from a missing one
        for (long any : new long[]{id, id + 100}) send(get(path(any) + "/homework"), OUTSIDER, null).andExpect(status().isForbidden());
        done(id, MEMBER, "x").andExpect(status().isNoContent());
        send(get(path(id) + "/homework"), LEADER, null).andExpect(status().isOk());
        long otherGroup = group("다른 스터디", StudyGroup.Kind.STUDY, OUTSIDER);
        send(get("/api/study-groups/" + otherGroup + "/sessions/" + id + "/homework"), OUTSIDER, null).andExpect(status().isNotFound());
    }

    @Test void homeworkNeedsAStudyThatRunsAndARoundThatHasSome() throws Exception {
        long none = body(send(post(path()), LEADER, round()).andExpect(status().isCreated())).get("id").asLong();
        done(none, MEMBER, "x").andExpect(status().isConflict());
        send(get(path(none) + "/homework"), LEADER, null).andExpect(status().isOk()).andExpect(jsonPath("$.length()").value(0));
        long id = homeworkRound(due(1));
        done(id, MEMBER, "x").andExpect(status().isNoContent());
        setStatus(StudyGroup.Status.ENDED);
        done(id, OTHER_MEMBER, "x").andExpect(status().isConflict());
        send(delete(mine(id)), MEMBER, null).andExpect(status().isConflict());
        send(get(path(id) + "/homework"), LEADER, null).andExpect(status().isOk()).andExpect(jsonPath("$[0].note").value("x"));

        long club = group("밴드 소모임", StudyGroup.Kind.CLUB, LEADER);
        String clubPath = "/api/study-groups/" + club + "/sessions";
        send(post(clubPath), LEADER, round().put("homework", HOMEWORK)).andExpect(status().isBadRequest());
        // the shared round form sends an empty homework box for a club
        long clubRound = body(send(post(clubPath), LEADER, round().put("homework", "").put("place", "합주실")).andExpect(status().isCreated())).get("id").asLong();
        send(put(clubPath + "/" + clubRound + "/homework/me"), LEADER, json.createObjectNode()).andExpect(status().isBadRequest());
        send(get(clubPath + "/" + clubRound + "/homework"), LEADER, null).andExpect(status().isBadRequest());
        send(get(clubPath + "/" + clubRound + "/homework"), OFFICER, null).andExpect(status().isNotFound());
        send(put(clubPath + "/" + clubRound + "/homework/me"), OUTSIDER, json.createObjectNode()).andExpect(status().isNotFound());
    }

    @Test void removingTheHomeworkRemovesWhatWasHandedInButEditingItDoesNot() throws Exception {
        long id = homeworkRound(due(1));
        done(id, MEMBER, "x").andExpect(status().isNoContent());
        JsonNode edited = body(send(put(path(id)), LEADER, round().put("version", read(id, LEADER).get("version").asLong()).put("homework", "문제 4개로 변경")).andExpect(status().isOk()));
        assertThat(edited.get("homeworkDoneCount").asInt()).isEqualTo(1);
        JsonNode removed = body(send(put(path(id)), LEADER, round().put("version", edited.get("version").asLong()).put("homework", "")).andExpect(status().isOk()));
        JsonNode next = body(send(put(path(id)), LEADER, round().put("version", removed.get("version").asLong()).put("homework", "다른 과제")).andExpect(status().isOk()));
        assertThat(next.get("homeworkDoneCount").asInt()).isZero();
        assertThat(read(id, MEMBER).get("myHomework").isNull()).isTrue();
    }

    @Test void leavingKeepsTheRowOutOfTheListAndDeletingTheAccountErasesIt() throws Exception {
        long id = homeworkRound(due(1));
        done(id, MEMBER, "x").andExpect(status().isNoContent());
        done(id, OTHER_MEMBER, "y").andExpect(status().isNoContent());
        send(delete("/api/study-groups/" + groupId + "/members/" + MEMBER), LEADER, null).andExpect(status().is2xxSuccessful());
        assertThat(submissions.findBySessionIdAndStudentId(id, MEMBER)).isPresent();
        send(get(path(id) + "/homework"), LEADER, null).andExpect(jsonPath("$.length()").value(1)).andExpect(jsonPath("$[0].name").value(OTHER_MEMBER));
        assertThat(read(id, LEADER).get("homeworkDoneCount").asInt()).isEqualTo(1);
        assertThat(read(id, LEADER).get("homeworkTotal").asInt()).isEqualTo(1);
        admin.deleteByStudentId(MEMBER);
        em.flush();
        assertThat(submissions.findBySessionIdIn(List.of(id))).extracting(StudyHomeworkSubmission::getStudentId).containsExactly(OTHER_MEMBER);
    }

    // ---- notifications

    @Test void roundNewsGoesOnceToFullMembersAndOpensTheRound() throws Exception {
        rank(OTHER_MEMBER, Member.Role.ASSOCIATE);
        ObjectNode write = round().put("startTime", "19:30").put("homework", HOMEWORK).put("homeworkDueAt", due(5));
        JsonNode made = body(send(post(path()), LEADER, write).andExpect(status().isCreated()));
        long id = made.get("id").asLong();
        String url = "/study/groups/" + groupId + "?round=" + id;
        assertThat(notes(MEMBER)).singleElement().satisfies(n -> {
            assertThat(n.getType()).isEqualTo(Notification.Type.STUDY_ACTIVITY);
            assertThat(n.getAcceptUrl()).isEqualTo(url);
            assertThat(n.getMessage()).contains("자료구조 1회차", "19:30", "과제가 있습니다(마감");
        });
        for (String nobody : List.of(LEADER, OTHER_MEMBER, OFFICER, OUTSIDER, PENDING, REMOVED)) assertThat(notes(nobody)).as(nobody).isEmpty();

        // topic, notes, links and the deadline alone are not news
        ObjectNode quiet = round().put("topic", "큐").put("notes", "노트북").put("homeworkDueAt", due(6)).put("version", made.get("version").asLong());
        quiet.putArray("links").add(link("", "https://example.com"));
        JsonNode same = body(send(put(path(id)), LEADER, quiet).andExpect(status().isOk()));
        assertThat(notes(MEMBER)).hasSize(1);
        JsonNode moved = body(send(put(path(id)), LEADER, round().put("version", same.get("version").asLong()).put("place", "공학관")).andExpect(status().isOk()));
        assertThat(messages(MEMBER)).hasSize(2).anyMatch(m -> m.contains("일정이 바뀌었습니다") && m.contains("공학관"));
        send(delete(path(id)), LEADER, null).andExpect(status().isNoContent());
        assertThat(notes(MEMBER)).hasSize(3).anyMatch(n -> n.getMessage().contains("취소") && n.getAcceptUrl().equals("/study/groups/" + groupId));
        assertThat(moved.get("place").asText()).isEqualTo("공학관");
    }

    @Test void homeworkAddedLaterIsNewsButOldRoundsAndClubsStayQuiet() throws Exception {
        ObjectNode past = round().put("date", now.toLocalDate().minusDays(7).toString());
        JsonNode record = body(send(post(path()), LEADER, past).andExpect(status().isCreated()));
        long id = record.get("id").asLong();
        assertThat(notes(MEMBER)).isEmpty();
        JsonNode assigned = body(send(put(path(id)), LEADER, past.deepCopy().put("version", record.get("version").asLong()).put("homework", HOMEWORK)).andExpect(status().isOk()));
        assertThat(messages(MEMBER)).singleElement().asString().contains("과제가 올라왔습니다").doesNotContain("일정");
        send(put(path(id)), LEADER, past.deepCopy().put("version", assigned.get("version").asLong()).put("startTime", "10:00")).andExpect(status().isOk());
        send(delete(path(id)), LEADER, null).andExpect(status().isNoContent());
        assertThat(notes(MEMBER)).hasSize(1);
        long club = group("밴드 소모임", StudyGroup.Kind.CLUB, LEADER);
        join(club, MEMBER, StudyGroupMember.Status.APPROVED);
        send(post("/api/study-groups/" + club + "/sessions"), LEADER, round()).andExpect(status().isCreated());
        assertThat(notes(MEMBER)).hasSize(1);
    }

    @Test void theReminderReachesOnlyMembersWhoAreNotDoneAndOnlyOnce() throws Exception {
        String third = "2026122409", bannedOne = "2026122410", demoted = "2026122411";
        for (String who : List.of(third, bannedOne, demoted)) {
            save(who, Member.Role.USER);
            join(groupId, who, StudyGroupMember.Status.APPROVED);
        }
        long id = homeworkRound(due(1));
        long later = homeworkRound(due(3));
        long over = homeworkRound(now.minusMinutes(1).toString());
        long noDue = homeworkRound(null);
        done(id, OTHER_MEMBER, null).andExpect(status().isNoContent());
        bans.ban(bannedOne, "6H");
        rank(demoted, Member.Role.ASSOCIATE);
        assertThat(homework.dueSoon()).containsExactly(id);
        for (long skipped : new long[]{later, over, noDue, id + 1000}) assertThat(homework.remind(skipped)).isZero();
        assertThat(homework.remind(id)).isEqualTo(2);
        assertThat(homework.remind(id)).isZero();
        assertThat(homework.dueSoon()).isEmpty();
        for (String who : List.of(MEMBER, third)) assertThat(notes(who)).filteredOn(n -> n.getMessage().contains("마감이 다가옵니다")).singleElement()
                .satisfies(n -> assertThat(n.getAcceptUrl()).isEqualTo("/study/groups/" + groupId + "?round=" + id));
        for (String who : List.of(LEADER, OTHER_MEMBER, bannedOne, demoted, PENDING, REMOVED, OFFICER)) assertThat(messages(who)).as(who).noneMatch(m -> m.contains("마감이 다가옵니다"));
        // the same deadline sent again is not a new one; a different one is
        JsonNode same = body(send(put(path(id)), LEADER, round().put("version", read(id, LEADER).get("version").asLong()).put("homeworkDueAt", due(1))).andExpect(status().isOk()));
        assertThat(homework.remind(id)).isZero();
        send(put(path(id)), LEADER, round().put("version", same.get("version").asLong()).put("homeworkDueAt", now.plusHours(1).toString())).andExpect(status().isOk());
        assertThat(homework.remind(id)).isEqualTo(2);
    }

    @Test void endedAndHiddenStudiesAreNotReminded() throws Exception {
        long id = homeworkRound(due(1));
        setStatus(StudyGroup.Status.ENDED);
        assertThat(homework.dueSoon()).isEmpty();
        assertThat(homework.remind(id)).isZero();
        setStatus(StudyGroup.Status.ACTIVE);
        StudyGroup group = groups.findById(groupId).orElseThrow();
        group.setHidden(true);
        groups.saveAndFlush(group);
        assertThat(homework.dueSoon()).isEmpty();
        assertThat(homework.remind(id)).isZero();
    }

    // ---- cards

    @Test void cardsShowWhereTheViewerStands() throws Exception {
        StudyGroup limited = groups.findById(groupId).orElseThrow();
        limited.setCapacity(5);
        groups.saveAndFlush(limited);
        send(post(path()), LEADER, round().put("date", now.toLocalDate().minusDays(1).toString()).put("topic", "지난 회차").put("homework", HOMEWORK)).andExpect(status().isCreated());
        send(post(path()), LEADER, round().put("date", day.plusDays(7).toString()).put("topic", "나중")).andExpect(status().isCreated());
        long next = body(send(post(path()), LEADER, round().put("startTime", "19:30").put("place", "공학관").put("homework", HOMEWORK)).andExpect(status().isCreated())).get("id").asLong();
        tie(next);

        JsonNode mine = card(MEMBER);
        assertThat(mine.get("capacity").asInt()).isEqualTo(5);
        assertThat(mine.get("memberCount").asInt()).isEqualTo(3);
        assertThat(mine.get("myStatus").asText()).isEqualTo("APPROVED");
        assertThat(mine.get("nextRound").toString()).isEqualTo("{\"id\":" + next + ",\"roundNo\":3,\"date\":\"" + day + "\",\"startTime\":\"19:30\",\"topic\":\"스택\",\"place\":\"공학관\"}");
        assertThat(mine.get("openHomeworkCount").asInt()).isEqualTo(2);
        done(next, MEMBER, null).andExpect(status().isNoContent());
        assertThat(card(MEMBER).get("openHomeworkCount").asInt()).isEqualTo(1);
        assertThat(card(LEADER).get("myStatus").asText()).isEqualTo("LEADER");
        assertThat(card(LEADER).get("openHomeworkCount").asInt()).isZero();
        assertThat(card(PENDING).get("myStatus").asText()).isEqualTo("PENDING");
        for (String who : java.util.Arrays.asList(PENDING, REMOVED, OUTSIDER, OFFICER, null)) {
            JsonNode seen = card(who);
            assertThat(seen.get("memberCount").asInt()).isEqualTo(3);
            if (!PENDING.equals(who)) assertThat(seen.get("myStatus").isNull()).as("status of %s", who).isTrue();
            assertThat(seen.get("nextRound").isNull()).as("next round for %s", who).isTrue();
            assertThat(seen.get("openHomeworkCount").isNull()).as("homework for %s", who).isTrue();
        }
        rank(MEMBER, Member.Role.ASSOCIATE);
        assertThat(card(MEMBER).get("myStatus").isNull()).isTrue();
        assertThat(card(MEMBER).get("nextRound").isNull()).isTrue();
        setStatus(StudyGroup.Status.ENDED);
        assertThat(card(OTHER_MEMBER).get("myStatus").asText()).isEqualTo("APPROVED");
        assertThat(card(OTHER_MEMBER).get("nextRound").isNull()).isTrue();
        assertThat(card(OTHER_MEMBER).get("openHomeworkCount").isNull()).isTrue();
    }

    @Test void theListAndTheRoundsCostTheSameHoweverManyThereAre() throws Exception {
        send(post(path()), LEADER, withLink("", "https://example.com").put("homework", HOMEWORK)).andExpect(status().isCreated());
        long list = statements(get("/api/study-groups")), roundList = statements(get(path()));
        for (int i = 0; i < 6; i++) {
            send(post(path()), LEADER, withLink("", "https://example.com").put("homework", HOMEWORK)).andExpect(status().isCreated());
            String leader = "20261225" + String.format("%02d", i);
            save(leader, Member.Role.USER);
            long id = group("스터디 " + i, StudyGroup.Kind.STUDY, leader);
            join(id, MEMBER, StudyGroupMember.Status.APPROVED);
            send(post("/api/study-groups/" + id + "/sessions"), leader, round().put("homework", HOMEWORK)).andExpect(status().isCreated());
        }
        assertThat(statements(get("/api/study-groups"))).isEqualTo(list);
        assertThat(statements(get(path()))).isEqualTo(roundList);
        assertThat(body(send(get("/api/study-groups"), MEMBER, null))).hasSize(7).allMatch(card -> !card.get("nextRound").isNull());
    }

    // ---- the leader keeps the room

    @Test void theCurrentLeaderEndsTheirOwnStudyButNobodyElseWithoutTheGrant() throws Exception {
        String end = "/api/study-groups/" + groupId + "/end";
        for (String who : List.of(MEMBER, OUTSIDER, PENDING)) send(post(end), who, null).andExpect(status().isForbidden());
        long other = group("다른 스터디", StudyGroup.Kind.STUDY, OUTSIDER);
        send(post(end), OUTSIDER, null).andExpect(status().isForbidden());
        send(put("/api/study-groups/" + groupId + "/leader"), ADMIN, json.createObjectNode().put("studentId", MEMBER)).andExpect(status().isOk());
        send(post(end), LEADER, null).andExpect(status().isForbidden());
        rank(MEMBER, Member.Role.ASSOCIATE);
        send(post(end), MEMBER, null).andExpect(status().isForbidden());
        rank(MEMBER, Member.Role.USER);
        send(post(end), MEMBER, null).andExpect(status().isOk()).andExpect(jsonPath("$.status").value("ENDED"));
        send(post(end), MEMBER, null).andExpect(status().isConflict());
        send(post("/api/study-groups/" + other + "/end"), OFFICER, null).andExpect(status().isOk());
        long club = group("밴드 소모임", StudyGroup.Kind.CLUB, LEADER);
        send(post("/api/study-groups/" + club + "/end"), LEADER, null).andExpect(status().isForbidden());
    }

    @Test void theCurrentLeaderDeletesAnyMaterialOfTheirStudyButEditsOnlyTheirOwn() throws Exception {
        long id = homeworkRound(null);
        long byMember = material(MEMBER, id), byLeader = material(LEADER, id);
        JsonNode list = body(send(get("/api/files?studyGroupId=" + groupId), OTHER_MEMBER, null).andExpect(status().isOk()));
        for (JsonNode file : list) {
            assertThat(file.get("byLeader").asBoolean()).isEqualTo(file.get("id").asLong() == byLeader);
            assertThat(file.get("uploaderName").asText()).isEqualTo(file.get("id").asLong() == byLeader ? LEADER : MEMBER);
        }
        send(get("/api/files/" + byLeader), OTHER_MEMBER, null).andExpect(jsonPath("$.byLeader").value(true));
        group("다른 스터디", StudyGroup.Kind.STUDY, OUTSIDER);
        send(delete("/api/files/" + byMember), OUTSIDER, null).andExpect(status().isNotFound());
        send(delete("/api/files/" + byMember), OTHER_MEMBER, null).andExpect(status().isForbidden());
        send(delete("/api/files/" + byLeader), MEMBER, null).andExpect(status().isForbidden());
        mvc.perform(multipart(org.springframework.http.HttpMethod.PUT, "/api/files/" + byMember).param("title", "바꿈").cookie(cookie(LEADER)).header("Origin", ORIGIN)).andExpect(status().isForbidden());

        send(put("/api/study-groups/" + groupId + "/leader"), ADMIN, json.createObjectNode().put("studentId", OTHER_MEMBER)).andExpect(status().isOk());
        send(delete("/api/files/" + byMember), LEADER, null).andExpect(status().isForbidden());
        send(get("/api/files/" + byLeader), MEMBER, null).andExpect(jsonPath("$.byLeader").value(false));
        rank(OTHER_MEMBER, Member.Role.ASSOCIATE);
        send(delete("/api/files/" + byMember), OTHER_MEMBER, null).andExpect(status().isNotFound());
        rank(OTHER_MEMBER, Member.Role.USER);
        send(delete("/api/files/" + byMember), OTHER_MEMBER, null).andExpect(status().isNoContent());
        assertThat(files.findById(byMember)).isEmpty();
    }

    @Test void anEndedStudyTakesNoNewMaterial() throws Exception {
        setStatus(StudyGroup.Status.ENDED);
        for (String who : List.of(LEADER, MEMBER, OFFICER)) upload(who, null).andExpect(status().isConflict());
        upload(OUTSIDER, null).andExpect(status().isForbidden());
        assertThat(files.findAll()).noneMatch(file -> Long.valueOf(groupId).equals(file.getStudyGroupId()));
    }

    @Test void aProposalTellsWhoeverMayApproveItAndADirectStudyTellsNobody() throws Exception {
        ObjectNode write = json.createObjectNode().put("name", "운영체제").put("description", "소개");
        long id = body(send(post("/api/study-groups"), MEMBER, write).andExpect(status().isCreated())).get("id").asLong();
        assertThat(notes(ADMIN)).singleElement().satisfies(n -> {
            assertThat(n.getType()).isEqualTo(Notification.Type.STUDY_ACTIVITY);
            assertThat(n.getMessage()).contains(MEMBER, "운영체제");
            assertThat(n.getAcceptUrl()).isEqualTo("/study/groups/" + id);
        });
        for (String who : List.of(LEADER, MEMBER, OTHER_MEMBER, OUTSIDER)) assertThat(notes(who)).as(who).isEmpty();
        send(post("/api/study-groups?direct=true"), OFFICER, write).andExpect(status().isCreated());
        send(post("/api/study-groups"), OUTSIDER, write.deepCopy().put("kind", "CLUB")).andExpect(status().isCreated());
        send(post("/api/study-groups"), ADMIN, write).andExpect(status().isCreated()); // nobody is told of their own proposal
        assertThat(notes(ADMIN)).hasSize(1);
    }

    // ---- helpers

    private String path() { return "/api/study-groups/" + groupId + "/sessions"; }
    private String path(long round) { return path() + "/" + round; }
    private String mine(long round) { return path(round) + "/homework/me"; }
    private String due(int days) { return now.plusDays(days).withSecond(30).toString(); }
    private ObjectNode round() { return json.createObjectNode().put("date", day.toString()).put("topic", "스택").put("notes", "실습"); }
    private ObjectNode link(String label, String url) { return json.createObjectNode().put("label", label).put("url", url); }
    private ObjectNode withLink(String label, String url) {
        ObjectNode write = round();
        write.putArray("links").add(link(label, url));
        return write;
    }
    private long homeworkRound(String dueAt) throws Exception {
        return body(send(post(path()), LEADER, round().put("homework", HOMEWORK).put("homeworkDueAt", dueAt)).andExpect(status().isCreated())).get("id").asLong();
    }
    private ResultActions done(long round, String who, String note) throws Exception { return send(put(mine(round)), who, json.createObjectNode().put("note", note)); }
    private JsonNode read(long round, String who) throws Exception { return body(send(get(path(round)), who, null).andExpect(status().isOk())); }

    private ResultActions send(MockHttpServletRequestBuilder request, String who, JsonNode content) throws Exception {
        if (who != null) request = request.cookie(cookie(who));
        if (content != null) request = request.contentType(MediaType.APPLICATION_JSON).content(content.toString());
        // Each request reads what the last one stored, as in production, not what this test still holds in memory.
        em.flush();
        em.clear();
        ResultActions result = mvc.perform(request.header("Origin", ORIGIN));
        em.flush();
        return result;
    }

    private long statements(MockHttpServletRequestBuilder request) throws Exception {
        Statistics statistics = em.getEntityManagerFactory().unwrap(SessionFactory.class).getStatistics();
        em.flush();
        em.clear();
        statistics.clear();
        mvc.perform(request.cookie(cookie(MEMBER))).andExpect(status().isOk());
        return statistics.getPrepareStatementCount();
    }

    private ResultActions upload(String who, Long round) throws Exception {
        var request = multipart("/api/files").file(new MockMultipartFile("files", "notes.pdf", "application/pdf", "%PDF-1.4".getBytes(StandardCharsets.UTF_8)))
                .param("title", "자료").param("studyGroupId", String.valueOf(groupId));
        if (round != null) request.param("studySessionId", round.toString());
        em.flush();
        em.clear();
        return mvc.perform(request.cookie(cookie(who)).header("Origin", ORIGIN));
    }
    private long material(String who, long round) throws Exception { return body(upload(who, round).andExpect(status().isOk())).get("id").asLong(); }

    private JsonNode card(String who) throws Exception {
        for (JsonNode card : body(send(get("/api/study-groups"), who, null).andExpect(status().isOk()))) if (card.get("id").asLong() == groupId) return card;
        throw new AssertionError("the study is not listed for " + who);
    }

    private List<Notification> notes(String who) { return notifications.findTop30ByRecipientStudentIdOrderByCreatedAtDesc(who); }
    private List<String> messages(String who) { return notes(who).stream().map(Notification::getMessage).toList(); }
    private JsonNode body(ResultActions result) throws Exception { return json.readTree(result.andReturn().getResponse().getContentAsByteArray()); }
    private Cookie cookie(String studentId) { return new Cookie("token", tokens.generateToken(studentId, 0)); }

    private void tie(long round) {
        GroupEvent event = new GroupEvent();
        event.setGroupId(groupId);
        event.setTitle("확정된 모임");
        event.setStartsAt(day.atTime(19, 30));
        event.setStudySessionId(round);
        events.saveAndFlush(event);
    }

    private void setStatus(StudyGroup.Status status) {
        StudyGroup group = groups.findById(groupId).orElseThrow();
        group.setStatus(status);
        groups.saveAndFlush(group);
    }

    private void rank(String studentId, Member.Role role) {
        Member member = members.findByStudentId(studentId).orElseThrow();
        member.setRole(role);
        members.saveAndFlush(member);
    }

    private long group(String name, StudyGroup.Kind kind, String leader) {
        StudyGroup group = new StudyGroup();
        group.setName(name);
        group.setKind(kind);
        group.setTerm("2026 2학기");
        group.setLeaderStudentId(leader);
        group.setCreatedBy(leader);
        group.setStatus(StudyGroup.Status.ACTIVE);
        long id = groups.saveAndFlush(group).getId();
        join(id, leader, StudyGroupMember.Status.APPROVED);
        return id;
    }

    private void join(long group, String studentId, StudyGroupMember.Status status) {
        StudyGroupMember row = new StudyGroupMember();
        row.setGroupId(group);
        row.setStudentId(studentId);
        row.setStatus(status);
        if (studentId.equals(groups.findById(group).orElseThrow().getLeaderStudentId())) row.setRole(StudyGroupMember.Role.LEADER);
        memberships.saveAndFlush(row);
    }

    private void save(String id, Member.Role role) {
        Member member = new Member();
        member.setStudentId(id);
        member.setName(id);
        member.setEmail(id + "@example.com");
        member.setEmailVerified(true);
        member.setPassword("unused");
        member.setRole(role);
        members.saveAndFlush(member);
    }
}
