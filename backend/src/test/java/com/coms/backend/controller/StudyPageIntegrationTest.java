package com.coms.backend.controller;

import com.coms.backend.domain.*;
import com.coms.backend.repository.*;
import com.coms.backend.security.JwtTokenProvider;
import com.coms.backend.service.StudyAccessService;
import com.coms.backend.service.StudyGroupService;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import jakarta.persistence.EntityManager;
import jakarta.servlet.http.Cookie;
import org.hibernate.SessionFactory;
import org.hibernate.stat.Statistics;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.request.AbstractMockHttpServletRequestBuilder;
import org.springframework.transaction.annotation.Transactional;

import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.util.List;
import java.util.function.Supplier;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

/** The study page: who it is for, its co-leaders, the log every full member reads, opened round files and the viewer's own attendance. */
@SpringBootTest(properties = {
        "jwt.secret=test-secret-key-with-at-least-32-chars",
        "cors.allowed-origins=https://coms.kw.ac.kr",
        "spring.jpa.properties.hibernate.generate_statistics=true",
        "spring.datasource.url=jdbc:h2:mem:study-page-test;MODE=PostgreSQL;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1",
        "storage.location=./build/test-uploads/study-page"
})
@AutoConfigureMockMvc
@Transactional
class StudyPageIntegrationTest {
    private static final String ORIGIN = "https://coms.kw.ac.kr";
    private static final String LEADER = "2026122601";
    private static final String CO = "2026122602";
    private static final String MEMBER = "2026122603";
    private static final String OUTSIDER = "2026122604";
    private static final String PENDING = "2026122605";
    private static final String REMOVED = "2026122606";
    private static final String ASSOCIATE = "2026122607";
    private static final String OFFICER = "2026122608";
    private static final String BASE = "/api/study-groups/";

    @Autowired MockMvc mvc;
    @Autowired JwtTokenProvider tokens;
    @Autowired MemberRepository members;
    @Autowired StudyGroupRepository groups;
    @Autowired StudyGroupMemberRepository memberships;
    @Autowired StudySessionRepository rounds;
    @Autowired GroupEventRepository events;
    @Autowired ArchiveFileRepository files;
    @Autowired RichBodyMediaRepository media;
    @Autowired NotificationRepository notifications;
    @Autowired EntityManager em;
    @Autowired StudyAccessService access;
    @Autowired StudyGroupService studies;
    private final ObjectMapper json = new ObjectMapper();
    private final LocalDate today = LocalDate.now(ZoneId.of("Asia/Seoul"));
    private long groupId;

    @BeforeEach void setUp() {
        for (String id : List.of(LEADER, CO, MEMBER, OUTSIDER, PENDING, REMOVED)) save(id, Member.Role.USER);
        save(ASSOCIATE, Member.Role.ASSOCIATE);
        save(OFFICER, Member.Role.OFFICER);
        groupId = group("자료구조", StudyGroup.Kind.STUDY, LEADER);
        for (String id : List.of(CO, MEMBER)) join(groupId, id, StudyGroupMember.Status.APPROVED);
        join(groupId, PENDING, StudyGroupMember.Status.PENDING);
        join(groupId, REMOVED, StudyGroupMember.Status.REMOVED);
    }

    // ---- the introduction and what was done

    @Test void theIntroductionSaysWhoItIsForAndAnOlderScreenKeepsIt() throws Exception {
        View made = edit(intro().put("level", "BEGINNER").put("audience", " 처음 배우는 사람 ").put("preparation", "노트북"), LEADER, 200);
        assertThat(made.text("audience")).isEqualTo("처음 배우는 사람");
        assertThat(made.text("preparation")).isEqualTo("노트북");
        View kept = edit(intro(), LEADER, 200);
        assertThat(kept.text("audience")).isEqualTo("처음 배우는 사람");
        assertThat(kept.text("preparation")).isEqualTo("노트북");
        send(get(BASE + groupId), OUTSIDER, null).andExpect(jsonPath("$.audience").value("처음 배우는 사람")).andExpect(jsonPath("$.preparation").value("노트북"));
        View cleared = edit(intro().put("audience", " ").put("preparation", ""), LEADER, 200);
        assertThat(cleared.node.get("audience").isNull()).isTrue();
        assertThat(cleared.node.get("preparation").isNull()).isTrue();
        edit(intro().put("audience", "가".repeat(501)), LEADER, 400);
        edit(intro().put("preparation", "가".repeat(1001)), LEADER, 400);
        edit(intro().put("audience", "가".repeat(500)).put("preparation", "가".repeat(1000)), LEADER, 200);

        ObjectNode club = intro().put("kind", "CLUB");
        send(post("/api/study-groups"), LEADER, club.deepCopy().put("audience", "누구나")).andExpect(status().isBadRequest());
        send(post("/api/study-groups"), LEADER, club.deepCopy().put("preparation", "없음")).andExpect(status().isBadRequest());
        send(post("/api/study-groups"), LEADER, club.deepCopy().put("audience", "").put("preparation", "")).andExpect(status().isCreated());
    }

    @Test void aRoundKeepsWhatWasDoneWhenAnOlderScreenSavesIt() throws Exception {
        long id = round(today, "스택");
        JsonNode written = body(send(put(session(id)), LEADER, write(id).put("log", " 괄호 검사를 함께 풀었다. ")).andExpect(status().isOk()));
        assertThat(written.get("log").asText()).isEqualTo("괄호 검사를 함께 풀었다.");
        assertThat(body(send(put(session(id)), LEADER, write(id)).andExpect(status().isOk())).get("log").asText()).isEqualTo("괄호 검사를 함께 풀었다.");
        send(put(session(id)), LEADER, write(id).put("log", "가".repeat(5001))).andExpect(status().isBadRequest());
        send(put(session(id)), MEMBER, write(id).put("log", "몰래")).andExpect(status().isForbidden());
        assertThat(body(send(put(session(id)), LEADER, write(id).put("log", " ")).andExpect(status().isOk())).get("log").isNull()).isTrue();
        long club = group("밴드", StudyGroup.Kind.CLUB, LEADER);
        ObjectNode round = json.createObjectNode().put("date", today.toString()).put("topic", "합주");
        send(post(BASE + club + "/sessions"), LEADER, round.deepCopy().put("log", "연습")).andExpect(status().isBadRequest());
        send(post(BASE + club + "/sessions"), LEADER, round).andExpect(status().isCreated());
    }

    // ---- co-leaders

    @Test void onlyTheLeaderAndAnOfficerAppointOrDismissACoLeader() throws Exception {
        for (String who : List.of(MEMBER, CO, OUTSIDER, PENDING, ASSOCIATE)) coLead(CO, true, who).andExpect(status().isForbidden());
        coLead(CO, true, null).andExpect(status().isUnauthorized());
        coLead(CO, true, LEADER).andExpect(status().isOk()).andExpect(jsonPath("$.role").value("CO_LEADER"));
        coLead(CO, true, LEADER).andExpect(status().isOk());
        assertThat(notifications.findTop30ByRecipientStudentIdOrderByCreatedAtDesc(CO)).singleElement()
                .satisfies(note -> assertThat(note.getMessage()).contains("자료구조", "공동 스터디장"));
        // A co-leader can neither make another one nor dismiss one, themself included.
        coLead(MEMBER, true, CO).andExpect(status().isForbidden());
        coLead(CO, false, CO).andExpect(status().isForbidden());
        coLead(MEMBER, true, OFFICER).andExpect(status().isOk());
        coLead(MEMBER, false, CO).andExpect(status().isForbidden());
        coLead(MEMBER, false, OFFICER).andExpect(status().isOk()).andExpect(jsonPath("$.role").value("MEMBER"));

        coLead(LEADER, true, LEADER).andExpect(status().isConflict());
        for (String id : List.of(PENDING, REMOVED)) coLead(id, true, LEADER).andExpect(status().isConflict());
        coLead(OUTSIDER, true, LEADER).andExpect(status().isNotFound());
        rank(MEMBER, Member.Role.ASSOCIATE);
        coLead(MEMBER, true, LEADER).andExpect(status().isForbidden());
        setStatus(StudyGroup.Status.ENDED);
        coLead(CO, false, LEADER).andExpect(status().isConflict());
        long club = group("밴드", StudyGroup.Kind.CLUB, LEADER);
        join(club, CO, StudyGroupMember.Status.APPROVED);
        for (String who : List.of(LEADER, OFFICER))
            send(put(BASE + club + "/members/" + CO + "/co-leader"), who, json.createObjectNode().put("coLeader", true)).andExpect(status().isNotFound());
    }

    /** Each line is one place that asks StudyAccessService who runs a study. */
    @Test void aCoLeaderDoesWhatTheLeaderDoesToRunTheStudy() throws Exception {
        long id = round(today, "스택"), later = round(today.plusDays(3), "큐");
        send(put(session(later)), LEADER, write(later).put("homework", "연습 문제")).andExpect(status().isOk());
        long byMember = upload(MEMBER, id);
        long album = body(send(post("/api/albums"), LEADER, json.createObjectNode().put("title", "모임 사진").put("groupId", groupId)).andExpect(status().is2xxSuccessful())).get("id").asLong();
        String mine = BASE + groupId;
        List<Supplier<ResultActions>> runs = List.of(
                () -> call(get(mine + "/attendance/rates"), null),
                () -> call(get(mine + "/attendance/rates.csv"), null),
                () -> call(get(session(later) + "/homework"), null),
                () -> call(get(mine + "/course-progress").param("courseId", "sql"), null),
                () -> call(post(session(id) + "/attendance/open"), json.createObjectNode().put("minutes", 5)),
                () -> call(post(session(id) + "/attendance/close"), null),
                () -> call(put(session(id) + "/attendance/members/" + MEMBER), json.createObjectNode().put("status", "LATE")),
                () -> call(post(mine + "/sessions"), json.createObjectNode().put("date", today.plusDays(5).toString()).put("topic", "트리")),
                () -> call(put(session(later)), write(later).put("topic", "덱")),
                () -> call(post(mine + "/notices"), json.createObjectNode().put("title", "공지").put("body", "내용").put("pinned", false)),
                () -> call(post(mine + "/polls"), poll()),
                () -> call(patch("/api/albums/" + album), json.createObjectNode().put("title", "바꾼 제목").put("publicAlbum", false)),
                () -> call(post("/api/room-bookings"), json.createObjectNode().put("startAt", today.plusDays(2) + "T10:00:00")
                        .put("endAt", today.plusDays(2) + "T11:00:00").put("purpose", "스터디").put("groupId", groupId)),
                () -> call(post(mine + "/invite-code"), null),
                () -> call(delete("/api/files/" + byMember), null),
                () -> call(put(mine + "/members/" + PENDING), json.createObjectNode().put("approved", true)),
                () -> call(delete(mine + "/members/" + PENDING), null),
                () -> call(post(mine + "/members/" + PENDING + "/restore"), null));
        caller = CO;
        for (int i = 0; i < runs.size(); i++) assertThat(code(runs.get(i))).as("call %d before the appointment", i).isEqualTo(403);
        assertThat(call(get("/api/room-bookings/groups"), null).andReturn().getResponse().getContentAsString()).isEqualTo("[]");
        coLead(CO, true, LEADER).andExpect(status().isOk());
        for (int i = 0; i < runs.size(); i++) assertThat(code(runs.get(i))).as("call %d as a co-leader", i).isBetween(200, 204);
        call(get("/api/room-bookings/groups"), null).andExpect(jsonPath("$[0].id").value(groupId)).andExpect(jsonPath("$.length()").value(1));

        View view = view(CO);
        assertThat(view.node.get("manager").asBoolean()).isTrue();
        assertThat(view.node.get("coLeader").asBoolean()).isTrue();
        assertThat(view.node.get("leader").asBoolean()).isFalse();
        edit(intro().put("audience", "누구나"), CO, 200);
        setStatus(StudyGroup.Status.RECRUITING);
        send(post(mine + "/start"), CO, null).andExpect(status().isOk());

        long pollId = body(send(get(mine + "/polls"), CO, null)).get(0).get("id").asLong();
        send(post(mine + "/polls/" + pollId + "/confirm"), CO, json.createObjectNode().put("date", today.plusDays(4).toString()).put("startMinute", 600)).andExpect(status().isCreated());
        // The round of a confirmed meeting: an officer who is only a member may not touch it, a co-leader may.
        long confirmed = body(send(get(mine + "/sessions"), CO, null)).findValuesAsText("id").stream().mapToLong(Long::parseLong).max().orElseThrow();
        join(groupId, OFFICER, StudyGroupMember.Status.APPROVED);
        send(put(session(confirmed)), OFFICER, write(confirmed)).andExpect(status().isForbidden());
        send(put(session(confirmed)), CO, write(confirmed)).andExpect(status().isOk());
        send(delete("/api/meeting-polls/" + pollId), MEMBER, null).andExpect(status().isForbidden());
        send(delete("/api/meeting-polls/" + pollId), CO, null).andExpect(status().is2xxSuccessful());
    }

    @Test void whatACoLeaderMayNotDo() throws Exception {
        coLead(CO, true, LEADER).andExpect(status().isOk());
        coLead(MEMBER, true, LEADER).andExpect(status().isOk());
        String mine = BASE + groupId;
        send(post(mine + "/end"), CO, null).andExpect(status().isForbidden());
        send(put(mine + "/leader"), CO, json.createObjectNode().put("studentId", MEMBER)).andExpect(status().isForbidden());
        send(put(mine + "/leader"), CO, json.createObjectNode().put("studentId", CO)).andExpect(status().isForbidden());
        send(put(mine + "/materials-open"), CO, json.createObjectNode().put("open", true)).andExpect(status().isForbidden());
        send(put(mine + "/hidden"), CO, json.createObjectNode().put("hidden", true)).andExpect(status().isForbidden());
        send(delete(mine + "/members/" + MEMBER), CO, null).andExpect(status().isForbidden()); // another co-leader
        send(delete(mine + "/members/" + LEADER), CO, null).andExpect(status().isConflict());
        assertThat(row(MEMBER).getRole()).isEqualTo(StudyGroupMember.Role.CO_LEADER);
        send(delete(mine + "/members/" + MEMBER), LEADER, null).andExpect(status().isNoContent());
        assertThat(row(MEMBER).getRole()).isEqualTo(StudyGroupMember.Role.MEMBER);
        send(post(mine + "/members/" + MEMBER + "/restore"), CO, null).andExpect(status().isOk()).andExpect(jsonPath("$.role").value("MEMBER"));
    }

    @Test void thePowersEndWithTheRankTheMembershipOrTheRole() throws Exception {
        String rates = BASE + groupId + "/attendance/rates";
        coLead(CO, true, LEADER).andExpect(status().isOk());
        send(get(rates), CO, null).andExpect(status().isOk());
        rank(CO, Member.Role.ASSOCIATE);
        send(get(rates), CO, null).andExpect(status().isForbidden());
        assertThat(view(MEMBER).node.get("coLeaders")).isEmpty();
        assertThat(card(MEMBER).get("coLeaders")).isEmpty();
        assertThat(send(get("/api/room-bookings/groups"), CO, null).andReturn().getResponse().getContentAsString()).isEqualTo("[]");
        rank(CO, Member.Role.USER);
        send(get(rates), CO, null).andExpect(status().isOk());

        coLead(CO, false, LEADER).andExpect(status().isOk());
        send(get(rates), CO, null).andExpect(status().isForbidden());
        coLead(CO, true, LEADER).andExpect(status().isOk());
        send(delete(BASE + groupId + "/members/" + CO), LEADER, null).andExpect(status().isNoContent());
        send(get(rates), CO, null).andExpect(status().isForbidden());
        send(post(BASE + groupId + "/members/" + CO + "/restore"), LEADER, null).andExpect(status().isOk());
        send(get(rates), CO, null).andExpect(status().isForbidden());
        coLead(CO, true, LEADER).andExpect(status().isOk());
        send(delete(BASE + groupId + "/members/me"), CO, null).andExpect(status().isNoContent());
        send(get(rates), CO, null).andExpect(status().isForbidden());

        // A CO_LEADER row in a CLUB, however it got there, gives nothing.
        long club = group("밴드", StudyGroup.Kind.CLUB, LEADER);
        join(club, MEMBER, StudyGroupMember.Status.APPROVED);
        StudyGroupMember stray = memberships.findByGroupIdAndStudentId(club, MEMBER).orElseThrow();
        stray.setRole(StudyGroupMember.Role.CO_LEADER);
        memberships.saveAndFlush(stray);
        send(get(BASE + club), MEMBER, null).andExpect(jsonPath("$.manager").value(false)).andExpect(jsonPath("$.coLeaders").isEmpty());
        send(post(BASE + club + "/polls"), MEMBER, poll()).andExpect(status().isForbidden());
    }

    @Test void theLeaderHandsTheStudyToOneOfItsMembersAndNoOldRoleStays() throws Exception {
        String leader = BASE + groupId + "/leader";
        coLead(CO, true, LEADER).andExpect(status().isOk());
        send(put(leader), MEMBER, json.createObjectNode().put("studentId", MEMBER)).andExpect(status().isForbidden());
        // An account that is not in the study and one that does not exist look the same to the leader.
        for (String id : List.of(OUTSIDER, PENDING, REMOVED, "2026129999"))
            send(put(leader), LEADER, json.createObjectNode().put("studentId", id)).andExpect(status().isConflict());
        send(put(leader), LEADER, json.createObjectNode().put("studentId", CO)).andExpect(status().isOk()).andExpect(jsonPath("$.manager").value(false));
        assertThat(row(CO).getRole()).isEqualTo(StudyGroupMember.Role.LEADER);
        assertThat(row(LEADER).getRole()).isEqualTo(StudyGroupMember.Role.MEMBER);
        assertThat(view(MEMBER).node.get("coLeaders")).isEmpty();
        send(get(BASE + groupId + "/attendance/rates"), LEADER, null).andExpect(status().isForbidden());
        send(put(leader), LEADER, json.createObjectNode().put("studentId", LEADER)).andExpect(status().isForbidden());
        send(put(leader), OFFICER, json.createObjectNode().put("studentId", LEADER)).andExpect(status().isOk());
        assertThat(row(CO).getRole()).isEqualTo(StudyGroupMember.Role.MEMBER);
        rank(LEADER, Member.Role.ASSOCIATE);
        send(put(leader), LEADER, json.createObjectNode().put("studentId", CO)).andExpect(status().isForbidden());
        // A CLUB still changes hands through an officer only.
        long club = group("밴드", StudyGroup.Kind.CLUB, MEMBER);
        join(club, CO, StudyGroupMember.Status.APPROVED);
        send(put(BASE + club + "/leader"), MEMBER, json.createObjectNode().put("studentId", CO)).andExpect(status().isForbidden());
    }

    @Test void theCardAndThePageNameTheCoLeadersAndBothHearOfAnApplication() throws Exception {
        coLead(CO, true, LEADER).andExpect(status().isOk());
        for (JsonNode shown : List.of(card(OUTSIDER), view(OUTSIDER).node)) {
            assertThat(shown.get("coLeaders")).hasSize(1);
            assertThat(shown.get("coLeaders").get(0).get("name").asText()).isEqualTo("이름 " + CO);
            assertThat(shown.get("coLeaders").get(0).has("studentId")).isFalse();
        }
        assertThat(card(null).get("coLeaders")).isEmpty();
        send(post(BASE + groupId + "/join"), OUTSIDER, json.createObjectNode()).andExpect(status().isOk());
        for (String who : List.of(LEADER, CO)) assertThat(notifications.findTop30ByRecipientStudentIdOrderByCreatedAtDesc(who))
                .anySatisfy(note -> assertThat(note.getMessage()).contains("가입을 신청했습니다"));
        assertThat(notifications.findTop30ByRecipientStudentIdOrderByCreatedAtDesc(MEMBER)).isEmpty();
    }

    @Test void aLeaderBelowUserHearsNothingAndAnApplicationStillReachesSomeone() throws Exception {
        coLead(CO, true, LEADER).andExpect(status().isOk());
        notifications.deleteAll();
        rank(LEADER, Member.Role.ASSOCIATE);
        send(post(BASE + groupId + "/join"), OUTSIDER, json.createObjectNode()).andExpect(status().isOk());
        assertThat(told(LEADER)).isEmpty();
        assertThat(told(CO)).hasSize(1).allSatisfy(text -> assertThat(text).contains("가입을 신청했습니다"));
        assertThat(told(OFFICER)).isEmpty();

        // Nobody is left who could answer, so the officers who can are told.
        rank(CO, Member.Role.ASSOCIATE);
        memberships.delete(row(OUTSIDER));
        send(post(BASE + groupId + "/join"), OUTSIDER, json.createObjectNode()).andExpect(status().isOk());
        assertThat(told(LEADER)).isEmpty();
        assertThat(told(CO)).hasSize(1);
        assertThat(told(OFFICER)).hasSize(1).allSatisfy(text -> assertThat(text).contains("가입을 신청했습니다"));

        // Neither an officer's own addition nor a join that needs no answer tells anyone else.
        memberships.delete(row(OUTSIDER));
        send(post(BASE + groupId + "/members"), OFFICER, json.createObjectNode().put("studentId", OUTSIDER)).andExpect(status().isOk());
        memberships.delete(row(OUTSIDER));
        StudyGroup study = groups.findById(groupId).orElseThrow();
        study.setJoinMode(StudyGroup.JoinMode.OPEN);
        groups.saveAndFlush(study);
        send(post(BASE + groupId + "/join"), OUTSIDER, json.createObjectNode()).andExpect(status().isOk());
        assertThat(told(LEADER)).isEmpty();
        assertThat(told(OFFICER)).hasSize(1);
    }

    private List<String> told(String studentId) {
        return notifications.findTop30ByRecipientStudentIdOrderByCreatedAtDesc(studentId).stream().map(note -> note.getMessage()).toList();
    }

    @Test void aLeaderBelowUserRunsNothingAndIsNotACoLeader() throws Exception {
        long club = group("밴드", StudyGroup.Kind.CLUB, LEADER);
        long album = body(send(post("/api/albums"), LEADER, json.createObjectNode().put("title", "합주").put("groupId", club)).andExpect(status().is2xxSuccessful())).get("id").asLong();
        send(post(BASE + club + "/polls"), LEADER, poll()).andExpect(status().isCreated());
        long poll = body(send(get(BASE + club + "/polls"), LEADER, null)).get(0).get("id").asLong();
        assertThat(view(LEADER).node.get("coLeader").asBoolean()).isFalse();
        for (long id : List.of(groupId, club)) assertThat(access.runs(id, LEADER)).isTrue();
        rank(LEADER, Member.Role.ASSOCIATE);
        View demoted = view(LEADER);
        for (String field : List.of("coLeader", "manager")) assertThat(demoted.node.get(field).asBoolean()).as(field).isFalse();
        for (long id : List.of(groupId, club)) assertThat(access.runs(id, LEADER)).isFalse();
        // A 소모임 was already closed to them before it ever asks who runs it.
        send(delete("/api/meeting-polls/" + poll), LEADER, null).andExpect(status().isNotFound());
        send(delete("/api/albums/" + album), LEADER, null).andExpect(status().isNotFound());
        rank(LEADER, Member.Role.USER);
        send(delete("/api/meeting-polls/" + poll), LEADER, null).andExpect(status().is2xxSuccessful());
        send(delete("/api/albums/" + album), LEADER, null).andExpect(status().is2xxSuccessful());
    }

    /** Deleting the leader's account ends the study; the co-leader looks after what is left and decides nothing more than before. */
    @Test void whatACoLeaderStillDoesOnceTheLeadersAccountIsGone() throws Exception {
        long id = round(today, "스택");
        coLead(CO, true, LEADER).andExpect(status().isOk());
        long inRound = upload(MEMBER, id), loose = upload(LEADER, null);
        em.flush();
        studies.deleteDataForMember(LEADER);
        members.delete(members.findByStudentId(LEADER).orElseThrow());
        em.flush();

        String mine = BASE + groupId;
        View view = view(CO);
        assertThat(view.text("status")).isEqualTo("ENDED");
        assertThat(view.node.get("leaderStudentId").isNull()).isTrue();
        assertThat(view.text("leaderName")).isEqualTo("리더 없음");
        for (String field : List.of("manager", "coLeader")) assertThat(view.node.get(field).asBoolean()).as(field).isTrue();
        assertThat(roles(OUTSIDER)).containsExactly("이름 " + CO + " CO_LEADER", "이름 " + MEMBER + " MEMBER");
        send(get(mine + "/log"), OUTSIDER, null).andExpect(status().isOk());

        for (String path : List.of("/sessions", "/members", "/attendance/rates")) send(get(mine + path), CO, null).andExpect(status().isOk());
        move(loose, id, CO).andExpect(status().isOk());
        send(delete("/api/files/" + inRound), CO, null).andExpect(status().isNoContent());
        // An ended study stays as it was.
        long version = view.node.get("version").asLong();
        send(put(mine), CO, intro().put("version", version)).andExpect(status().isConflict());
        send(put(session(id)), CO, write(id).put("log", "늦은 기록")).andExpect(status().isConflict());
        send(post(mine + "/sessions"), CO, json.createObjectNode().put("date", today.toString()).put("topic", "큐")).andExpect(status().isConflict());
        send(post(mine + "/start"), CO, null).andExpect(status().isConflict());
        // What only the owner decides falls to the officers, not to the co-leader.
        open(true, CO).andExpect(status().isForbidden());
        coLead(MEMBER, true, CO).andExpect(status().isForbidden());
        for (String next : List.of(CO, MEMBER)) send(put(mine + "/leader"), CO, json.createObjectNode().put("studentId", next)).andExpect(status().isForbidden());
        open(true, OFFICER).andExpect(status().isOk());
        send(put(mine + "/leader"), OFFICER, json.createObjectNode().put("studentId", CO)).andExpect(status().isOk()).andExpect(jsonPath("$.status").value("ENDED"));
        assertThat(roles(OUTSIDER)).containsExactly("이름 " + CO + " LEADER", "이름 " + MEMBER + " MEMBER");
    }

    // ---- who took part

    @Test void everyFullMemberSeesWhoTookPartAndNobodyWhoDidNot() throws Exception {
        coLead(CO, true, LEADER).andExpect(status().isOk());
        for (StudyGroup.Status status : List.of(StudyGroup.Status.RECRUITING, StudyGroup.Status.ACTIVE, StudyGroup.Status.ENDED)) {
            setStatus(status);
            for (String who : List.of(OUTSIDER, PENDING, REMOVED, MEMBER, LEADER, OFFICER)) {
                assertThat(roles(who)).as(who).containsExactly("이름 " + LEADER + " LEADER", "이름 " + CO + " CO_LEADER", "이름 " + MEMBER + " MEMBER");
                for (JsonNode person : body(send(get(BASE + groupId + "/participants"), who, null)))
                    assertThat(person.fieldNames()).toIterable().containsExactlyInAnyOrder("name", "role", "profileId", "generation");
            }
            send(get(BASE + groupId + "/participants"), ASSOCIATE, null).andExpect(status().isForbidden());
            send(get(BASE + groupId + "/participants"), null, null).andExpect(status().isUnauthorized());
            // The list for running the study, with the student ids, stays with its members.
            send(get(BASE + groupId + "/members"), OUTSIDER, null).andExpect(status().isForbidden());
        }
        send(put(BASE + groupId + "/hidden"), OFFICER, json.createObjectNode().put("hidden", true)).andExpect(status().isOk());
        for (String who : List.of(OUTSIDER, PENDING, REMOVED, ASSOCIATE)) send(get(BASE + groupId + "/participants"), who, null).andExpect(status().isNotFound());
        for (String who : List.of(LEADER, MEMBER, OFFICER)) assertThat(roles(who)).hasSize(3);
        long club = group("밴드", StudyGroup.Kind.CLUB, LEADER);
        for (String who : List.of(LEADER, OUTSIDER, OFFICER)) send(get(BASE + club + "/participants"), who, null).andExpect(status().isNotFound());
    }

    /** Until an officer approves the proposal it is only an idea: nobody outside reads its rounds, names or files, on any path. */
    @Test void aStudyNotApprovedYetShowsOutsidersNothingOfItsRounds() throws Exception {
        long id = round(today, "스택");
        long file = upload(MEMBER, id);
        long mediaId = media(file);
        StudyGroup proposal = groups.findById(groupId).orElseThrow();
        proposal.setStatus(StudyGroup.Status.PROPOSED);
        proposal.setMaterialsOpen(true); // however it got there
        groups.saveAndFlush(proposal);

        for (String who : List.of(OUTSIDER, PENDING, REMOVED)) {
            for (String path : List.of("/log", "/participants")) send(get(BASE + groupId + path), who, null).andExpect(status().isNotFound());
            assertClosed(who, file, mediaId);
            assertThat(card(who).get("roundsDone").isNull()).as(who).isTrue();
        }
        for (String who : List.of(LEADER, MEMBER, OFFICER)) {
            for (String path : List.of("/log", "/participants")) send(get(BASE + groupId + path), who, null).andExpect(status().isOk());
            assertReadable(who, file, mediaId);
            assertThat(card(who).get("roundsDone").asLong()).as(who).isEqualTo(1);
        }
        for (String who : List.of(LEADER, OFFICER)) for (boolean on : new boolean[]{true, false}) open(on, who).andExpect(status().isConflict());

        send(post(BASE + groupId + "/approve"), OFFICER, null).andExpect(status().isOk());
        for (String path : List.of("/log", "/participants")) send(get(BASE + groupId + path), OUTSIDER, null).andExpect(status().isOk());
        assertReadable(OUTSIDER, file, mediaId);
        assertThat(card(OUTSIDER).get("roundsDone").asLong()).isEqualTo(1);
        open(false, LEADER).andExpect(status().isOk());
        assertClosed(OUTSIDER, file, mediaId);
    }

    // ---- the log

    @Test void everyFullMemberReadsTheLogAndNothingElseAboutTheRounds() throws Exception {
        long first = round(today.minusDays(7), "배열"), second = round(today, "스택"), ahead = round(today.plusDays(7), "다음 주제");
        send(put(session(second)), LEADER, write(second).put("log", "괄호 검사").put("notes", "비밀 메모").put("place", "비밀 장소").put("homework", "비밀 과제")
                .set("links", json.createArrayNode().add(json.createObjectNode().put("label", "비밀 링크").put("url", "https://example.com/secret")))).andExpect(status().isOk());
        send(put(session(ahead)), LEADER, write(ahead).put("log", "미리 쓴 글")).andExpect(status().isOk());
        send(post(session(second) + "/attendance/open"), LEADER, json.createObjectNode().put("minutes", 5)).andExpect(status().isOk());
        mark(second, MEMBER, "PRESENT");
        mark(second, CO, "LATE");
        mark(second, LEADER, "ABSENT");
        upload(MEMBER, second);
        tie(first);

        for (StudyGroup.Status status : List.of(StudyGroup.Status.ACTIVE, StudyGroup.Status.ENDED)) {
            setStatus(status);
            for (String who : List.of(OUTSIDER, PENDING, REMOVED, MEMBER, LEADER, OFFICER)) {
                ResultActions answer = send(get(BASE + groupId + "/log"), who, null).andExpect(status().isOk());
                assertThat(body(answer).toString()).as(who).isEqualTo("[{\"id\":%d,\"roundNo\":2,\"date\":\"%s\",\"topic\":\"스택\",\"log\":\"괄호 검사\",\"presentCount\":2,\"materialCount\":1},"
                        .formatted(second, today) + "{\"id\":%d,\"roundNo\":1,\"date\":\"%s\",\"topic\":\"배열\",\"log\":null,\"presentCount\":null,\"materialCount\":0}]".formatted(first, today.minusDays(7)));
            }
            send(get(BASE + groupId + "/log"), ASSOCIATE, null).andExpect(status().isForbidden());
            send(get(BASE + groupId + "/log"), null, null).andExpect(status().isUnauthorized());
            for (String path : List.of("/sessions", "/sessions/" + second, "/sessions/" + second + "/attendance/roster", "/members", "/attendance/rates"))
                send(get(BASE + groupId + path), OUTSIDER, null).andExpect(status().isForbidden());
            send(get(BASE + groupId + "/messages"), OUTSIDER, null).andExpect(status().isNotFound());
        }
    }

    @Test void aHiddenStudyAndAClubHaveNoLogForOutsiders() throws Exception {
        round(today, "스택");
        send(put(BASE + groupId + "/hidden"), OFFICER, json.createObjectNode().put("hidden", true)).andExpect(status().isOk());
        for (String who : List.of(OUTSIDER, PENDING, REMOVED, ASSOCIATE)) send(get(BASE + groupId + "/log"), who, null).andExpect(status().isNotFound());
        for (String who : List.of(LEADER, MEMBER, OFFICER)) send(get(BASE + groupId + "/log"), who, null).andExpect(status().isOk());
        long club = group("밴드", StudyGroup.Kind.CLUB, LEADER);
        for (String who : List.of(LEADER, OUTSIDER, OFFICER)) send(get(BASE + club + "/log"), who, null).andExpect(status().isNotFound());
    }

    // ---- the files of the rounds

    @Test void theFilesOfTheRoundsOpenToEveryFullMemberOnlyWhileTheLeaderSaysSo() throws Exception {
        long id = round(today, "스택");
        long inRound = upload(MEMBER, id), loose = upload(MEMBER, null);
        long mediaId = media(inRound), looseMedia = media(loose);
        for (String who : List.of(OUTSIDER, REMOVED, PENDING, ASSOCIATE)) assertClosed(who, inRound, mediaId);
        for (String who : List.of(CO, MEMBER, OUTSIDER, ASSOCIATE)) open(true, who).andExpect(status().isForbidden());
        open(true, null).andExpect(status().isUnauthorized());
        open(true, LEADER).andExpect(status().isOk()).andExpect(jsonPath("$.materialsOpen").value(true));

        for (String who : List.of(OUTSIDER, REMOVED, PENDING)) {
            assertReadable(who, inRound, mediaId);
            assertThat(code(get("/api/rich-media/" + looseMedia), who)).isEqualTo(404);
            // The file without a round is not part of what was opened, on any path.
            for (String path : paths(loose)) assertThat(code(get(path), who)).as("%s %s", who, path).isEqualTo(404);
            assertThat(ids(get("/api/files"), who)).contains(inRound).doesNotContain(loose);
            assertThat(ids(get("/api/files?studyGroupId=" + groupId), who)).containsExactly(inRound);
            assertThat(ids(get("/api/files?studyGroupId=" + groupId + "&studySessionId=" + id), who)).containsExactly(inRound);
        }
        assertThat(ids(get("/api/files?studyGroupId=" + groupId), MEMBER)).containsExactlyInAnyOrder(inRound, loose);
        for (String who : new String[]{ASSOCIATE, null}) assertClosed(who, inRound, mediaId);

        setStatus(StudyGroup.Status.ENDED);
        assertReadable(OUTSIDER, inRound, mediaId);
        send(put(BASE + groupId + "/hidden"), OFFICER, json.createObjectNode().put("hidden", true)).andExpect(status().isOk());
        assertClosed(OUTSIDER, inRound, mediaId);
        send(put(BASE + groupId + "/hidden"), OFFICER, json.createObjectNode().put("hidden", false)).andExpect(status().isOk());
        open(false, OFFICER).andExpect(status().isOk());
        assertClosed(OUTSIDER, inRound, mediaId);
        assertThat(code(get("/api/files/" + inRound), MEMBER)).isEqualTo(200);

        long club = group("밴드", StudyGroup.Kind.CLUB, LEADER);
        for (String who : List.of(LEADER, OFFICER)) send(put(BASE + club + "/materials-open"), who, json.createObjectNode().put("open", true)).andExpect(status().isNotFound());
    }

    /** A running invite-only study whose files were uploaded without a round, before anyone could open anything. */
    @Test void theFilesWithoutARoundStayWithTheParticipantsOfAStudyNobodyOpened() throws Exception {
        StudyGroup study = groups.findById(groupId).orElseThrow();
        study.setJoinMode(StudyGroup.JoinMode.INVITE);
        groups.saveAndFlush(study);
        long first = upload(LEADER, null), second = upload(LEADER, null);
        long mediaId = media(first);
        send(get(BASE + groupId), OUTSIDER, null).andExpect(status().isOk()).andExpect(jsonPath("$.materialsOpen").value(false));
        for (String who : List.of(LEADER, MEMBER, OFFICER)) {
            assertThat(ids(get("/api/files?studyGroupId=" + groupId), who)).as(who).containsExactlyInAnyOrder(first, second);
            for (String path : paths(second)) assertThat(code(get(path), who)).as("%s %s", who, path).isEqualTo(200);
        }
        for (String who : new String[]{OUTSIDER, PENDING, REMOVED, ASSOCIATE, null}) for (long file : new long[]{first, second}) assertClosed(who, file, mediaId);
    }

    @Test void anOpenedFileIsReadOnlyForWhoeverIsNotInTheStudy() throws Exception {
        long id = round(today, "스택");
        long file = upload(MEMBER, id);
        open(true, LEADER).andExpect(status().isOk());
        send(delete(BASE + groupId + "/members/" + MEMBER), LEADER, null).andExpect(status().isNoContent());
        // The uploader is out of the study now, so even their own file is read only for them.
        for (String who : List.of(OUTSIDER, MEMBER)) {
            send(get("/api/files/" + file), who, null).andExpect(status().isOk());
            send(delete("/api/files/" + file), who, null).andExpect(status().isForbidden());
            assertThat(code(multipart(HttpMethod.PUT, "/api/files/" + file).param("title", "바꿈"), who)).isEqualTo(403);
            assertThat(code(patch("/api/files/" + file + "/visibility").contentType(MediaType.APPLICATION_JSON).content("{\"visibility\":\"PUBLIC\"}"), who)).isEqualTo(400);
            assertThat(code(patch("/api/files/" + file + "/author").contentType(MediaType.APPLICATION_JSON).content("{\"uploaderName\":\"나\"}"), who)).isEqualTo(403);
            assertThat(code(uploadRequest(id), who)).isEqualTo(403);
        }
        assertThat(files.findById(file).orElseThrow().getTitle()).isEqualTo("자료");
    }

    @Test void whoeverOnlyReadsAnOpenedFileCannotRecommendIt() throws Exception {
        long file = upload(MEMBER, round(today, "스택"));
        open(true, LEADER).andExpect(status().isOk());
        for (String who : List.of(OUTSIDER, PENDING, REMOVED)) {
            for (int value : new int[]{1, 0}) send(post("/api/files/" + file + "/vote"), who, json.createObjectNode().put("value", value)).andExpect(status().isForbidden());
            send(get("/api/files/" + file), who, null).andExpect(jsonPath("$.readOnly").value(true)).andExpect(jsonPath("$.upvotes").value(0));
            assertThat(readOnly(file, who)).as(who).isTrue();
        }
        for (String who : List.of(LEADER, MEMBER, OFFICER)) {
            send(post("/api/files/" + file + "/vote"), who, json.createObjectNode().put("value", 1)).andExpect(status().isOk()).andExpect(jsonPath("$.myVote").value(1));
            assertThat(readOnly(file, who)).as(who).isFalse();
        }
        send(get("/api/files/" + file), OUTSIDER, null).andExpect(jsonPath("$.upvotes").value(3));
        // A file of the club's own shelf is nobody's read-only file.
        long shared = body(send(multipart("/api/files").file(new MockMultipartFile("files", "shared.pdf", "application/pdf", "%PDF-1.4".getBytes(StandardCharsets.UTF_8)))
                .param("title", "공용"), MEMBER, null).andExpect(status().isOk())).get("id").asLong();
        assertThat(readOnly(shared, OUTSIDER)).isFalse();
        send(post("/api/files/" + shared + "/vote"), OUTSIDER, json.createObjectNode().put("value", 1)).andExpect(status().isOk());
    }

    @Test void whoeverManagesAStudyPutsALooseFileIntoOneOfItsOwnRounds() throws Exception {
        long id = round(today, "스택"), other = round(today.minusDays(1), "배열");
        long loose = upload(LEADER, null), mediaId = media(loose);
        coLead(CO, true, LEADER).andExpect(status().isOk());
        long elsewhere = group("운영체제", StudyGroup.Kind.STUDY, OUTSIDER);
        long theirs = body(send(post(BASE + elsewhere + "/sessions"), OUTSIDER, json.createObjectNode().put("date", today.toString()).put("topic", "프로세스")).andExpect(status().isCreated())).get("id").asLong();

        move(loose, id, MEMBER).andExpect(status().isForbidden());
        for (String who : List.of(OUTSIDER, PENDING, REMOVED, ASSOCIATE)) move(loose, id, who).andExpect(status().isNotFound());
        move(loose, id, null).andExpect(status().isUnauthorized());
        // The round of another study, one that does not exist, none at all, and the file of a study that is not theirs.
        for (String who : List.of(LEADER, CO, OFFICER)) for (long round : new long[]{theirs, 999_999}) move(loose, round, who).andExpect(status().isBadRequest());
        send(patch("/api/files/" + loose + "/round"), LEADER, json.createObjectNode()).andExpect(status().isBadRequest());
        move(loose, theirs, OUTSIDER).andExpect(status().isNotFound());
        move(999_999, id, LEADER).andExpect(status().isNotFound());
        long shared = body(send(multipart("/api/files").file(new MockMultipartFile("files", "shared.pdf", "application/pdf", "%PDF-1.4".getBytes(StandardCharsets.UTF_8)))
                .param("title", "공용"), LEADER, null).andExpect(status().isOk())).get("id").asLong();
        move(shared, id, LEADER).andExpect(status().isBadRequest());
        assertThat(files.findById(loose).orElseThrow().getStudySessionId()).isNull();

        open(true, LEADER).andExpect(status().isOk());
        assertThat(code(get("/api/files/" + loose), OUTSIDER)).isEqualTo(404);
        move(loose, id, CO).andExpect(status().isOk()).andExpect(jsonPath("$.studySessionId").value(id));
        // Being in a round is what opens it, on every path.
        assertReadable(OUTSIDER, loose, mediaId);
        move(loose, id, CO).andExpect(status().isOk()); // a second tap
        move(loose, other, CO).andExpect(status().isConflict());
        move(loose, other, OUTSIDER).andExpect(status().isForbidden());
        open(false, LEADER).andExpect(status().isOk());
        assertClosed(OUTSIDER, loose, mediaId);

        long byOfficer = upload(MEMBER, null), byLeader = upload(MEMBER, null);
        move(byOfficer, id, OFFICER).andExpect(status().isOk());
        setStatus(StudyGroup.Status.ENDED);
        move(byLeader, id, LEADER).andExpect(status().isOk());
        assertThat(ids(get("/api/files?studyGroupId=" + groupId + "&studySessionId=" + id), MEMBER)).containsExactlyInAnyOrder(loose, byOfficer, byLeader);
    }

    // ---- the viewer's own participation

    @Test void theListShowsTheViewersOwnAttendanceAndNobodyElses() throws Exception {
        long first = round(today.minusDays(1), "배열"), second = round(today, "스택");
        round(today, "출석을 부르지 않은 회차");
        round(today.plusDays(7), "다음 주제");
        for (long id : List.of(first, second)) {
            send(post(session(id) + "/attendance/open"), LEADER, json.createObjectNode().put("minutes", 5)).andExpect(status().isOk());
            mark(id, CO, "PRESENT");
        }
        mark(first, MEMBER, "LATE");
        mark(second, MEMBER, "ABSENT");
        // Joined after attendance was first opened: those rounds are not held against them.
        send(put(BASE + groupId + "/members/" + PENDING), LEADER, json.createObjectNode().put("approved", true)).andExpect(status().isOk());

        for (StudyGroup.Status status : List.of(StudyGroup.Status.ACTIVE, StudyGroup.Status.ENDED)) {
            setStatus(status);
            assertThat(card(MEMBER).get("myAttendance").toString()).isEqualTo("{\"attended\":1,\"eligible\":2}");
            assertThat(card(CO).get("myAttendance").toString()).isEqualTo("{\"attended\":2,\"eligible\":2}");
            assertThat(card(PENDING).get("myAttendance").toString()).isEqualTo("{\"attended\":0,\"eligible\":0}");
            for (String who : List.of(OUTSIDER, REMOVED, OFFICER)) assertThat(card(who).get("myAttendance").isNull()).as(who).isTrue();
            assertThat(card(OUTSIDER).get("roundsDone").asLong()).isEqualTo(3);
            assertThat(card(ASSOCIATE).get("roundsDone").isNull()).isTrue();
        }
        // The same numbers the leader reads in 멤버별 출석률.
        for (JsonNode rate : body(send(get(BASE + groupId + "/attendance/rates"), LEADER, null).andExpect(status().isOk()))) {
            JsonNode own = card(rate.get("studentId").asText()).get("myAttendance");
            assertThat(own.get("attended").asInt()).isEqualTo(rate.get("attended").asInt());
            assertThat(own.get("eligible").asInt()).isEqualTo(rate.get("eligible").asInt());
        }
        rank(MEMBER, Member.Role.ASSOCIATE);
        assertThat(card(MEMBER).get("myAttendance").isNull()).isTrue();
        setStatus(StudyGroup.Status.ACTIVE);
        for (String field : List.of("myAttendance", "roundsDone")) assertThat(card(null).get(field).isNull()).as(field).isTrue();
    }

    @Test void aProposalTakenBackIsListedOnlyForItsLeader() throws Exception {
        List<String> others = List.of(CO, OUTSIDER, ASSOCIATE, OFFICER);
        for (boolean ended : List.of(false, true)) {
            long proposal = group("접은 제안", StudyGroup.Kind.STUDY, LEADER), club = group("접은 소모임", StudyGroup.Kind.CLUB, LEADER);
            long together = group("둘이 하던 스터디", StudyGroup.Kind.STUDY, LEADER), held = group("회차를 연 스터디", StudyGroup.Kind.STUDY, LEADER);
            join(together, MEMBER, StudyGroupMember.Status.APPROVED);
            send(post(BASE + held + "/sessions"), LEADER, json.createObjectNode().put("date", today.toString()).put("topic", "첫 모임")).andExpect(status().isCreated());
            // A round still ahead when the study ended was never held.
            send(post(BASE + proposal + "/sessions"), LEADER, json.createObjectNode().put("date", today.plusDays(3).toString()).put("topic", "못 한 모임")).andExpect(status().isCreated());
            if (ended) for (long id : List.of(proposal, club, together, held)) {
                StudyGroup group = groups.findById(id).orElseThrow();
                group.setStatus(StudyGroup.Status.ENDED);
                groups.saveAndFlush(group);
            }
            assertThat(ids(get("/api/study-groups"), LEADER)).contains(proposal, together, held);
            for (String who : others) {
                List<Long> listed = ids(get("/api/study-groups"), who);
                assertThat(listed).as(who).contains(together, held);
                assertThat(listed.contains(proposal)).as("%s, ended %s", who, ended).isEqualTo(!ended);
                assertThat(ids(get("/api/study-groups?kind=CLUB"), who)).as(who).contains(club);
            }
        }
        // Its leader's account is gone: an officer may still name a new one, so the officer keeps finding it.
        long orphan = group("리더 없는 스터디", StudyGroup.Kind.STUDY, MEMBER);
        studies.deleteDataForMember(MEMBER);
        assertThat(ids(get("/api/study-groups"), OFFICER)).contains(orphan);
        assertThat(ids(get("/api/study-groups"), OUTSIDER)).doesNotContain(orphan);
    }

    @Test void theListCostsTheSameHoweverManyStudiesHaveCoLeaders() throws Exception {
        coLead(CO, true, LEADER).andExpect(status().isOk());
        round(today, "스택");
        long before = statements();
        for (int i = 0; i < 5; i++) {
            long id = group("스터디 " + i, StudyGroup.Kind.STUDY, OUTSIDER);
            for (String who : List.of(CO, MEMBER)) join(id, who, StudyGroupMember.Status.APPROVED);
            send(put(BASE + id + "/members/" + CO + "/co-leader"), OUTSIDER, json.createObjectNode().put("coLeader", true)).andExpect(status().isOk());
            send(post(BASE + id + "/sessions"), OUTSIDER, json.createObjectNode().put("date", today.toString()).put("topic", "주제")).andExpect(status().isCreated());
        }
        assertThat(statements()).isEqualTo(before);
    }

    // ---- helpers

    private String caller;
    private record View(JsonNode node) { String text(String field) { return node.get(field).asText(); } }

    private String session(long round) { return BASE + groupId + "/sessions/" + round; }
    private ObjectNode intro() { return json.createObjectNode().put("name", "자료구조").put("term", "2026 2학기"); }
    private ObjectNode poll() {
        ObjectNode write = json.createObjectNode().put("title", "다음 모임").put("startMinute", 600).put("endMinute", 720);
        write.putArray("dates").add(today.plusDays(4).toString());
        return write;
    }
    private View view(String who) throws Exception { return new View(body(send(get(BASE + groupId), who, null).andExpect(status().isOk()))); }
    private View edit(ObjectNode write, String who, int expected) throws Exception {
        long version = view(who).node.get("version").asLong();
        ResultActions answer = send(put(BASE + groupId), who, write.put("version", version)).andExpect(status().is(expected));
        return expected == 200 ? new View(body(answer)) : null;
    }
    private long round(LocalDate date, String topic) throws Exception {
        return body(send(post(BASE + groupId + "/sessions"), LEADER, json.createObjectNode().put("date", date.toString()).put("topic", topic)).andExpect(status().isCreated())).get("id").asLong();
    }
    /** An edit that changes nothing yet, with the version the round has now. */
    private ObjectNode write(long round) {
        em.flush();
        em.clear();
        StudySession stored = rounds.findById(round).orElseThrow();
        return json.createObjectNode().put("date", stored.getDate().toString()).put("topic", stored.getTopic()).put("notes", stored.getNotes()).put("version", stored.getVersion());
    }
    private ResultActions coLead(String studentId, boolean on, String who) throws Exception {
        return send(put(BASE + groupId + "/members/" + studentId + "/co-leader"), who, json.createObjectNode().put("coLeader", on));
    }
    private ResultActions open(boolean on, String who) throws Exception { return send(put(BASE + groupId + "/materials-open"), who, json.createObjectNode().put("open", on)); }
    private ResultActions move(long file, long round, String who) throws Exception { return send(patch("/api/files/" + file + "/round"), who, json.createObjectNode().put("studySessionId", round)); }
    private List<String> roles(String who) throws Exception {
        List<String> found = new java.util.ArrayList<>();
        body(send(get(BASE + groupId + "/participants"), who, null).andExpect(status().isOk())).forEach(person -> found.add(person.get("name").asText() + " " + person.get("role").asText()));
        return found;
    }
    private boolean readOnly(long file, String who) throws Exception {
        for (JsonNode row : body(send(get("/api/files"), who, null).andExpect(status().isOk()))) if (row.get("id").asLong() == file) return row.get("readOnly").asBoolean();
        throw new AssertionError("the file is not listed for " + who);
    }
    private void mark(long round, String studentId, String status) throws Exception {
        send(put(session(round) + "/attendance/members/" + studentId), LEADER, json.createObjectNode().put("status", status)).andExpect(status().isOk());
    }
    private StudyGroupMember row(String studentId) { return memberships.findByGroupIdAndStudentId(groupId, studentId).orElseThrow(); }

    private AbstractMockHttpServletRequestBuilder<?> uploadRequest(Long round) {
        var request = multipart("/api/files").file(new MockMultipartFile("files", "notes.pdf", "application/pdf", "%PDF-1.4".getBytes(StandardCharsets.UTF_8)))
                .param("title", "자료").param("studyGroupId", String.valueOf(groupId));
        if (round != null) request.param("studySessionId", round.toString());
        return request;
    }
    private long upload(String who, Long round) throws Exception { return body(send(uploadRequest(round), who, null).andExpect(status().isOk())).get("id").asLong(); }
    /** A picture in the text of a file, with its bytes really stored. */
    private long media(long file) throws Exception {
        byte[] png = java.util.Base64.getDecoder().decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==");
        long id = body(send(multipart("/api/rich-media/archive/images").file(new MockMultipartFile("image", "a.png", "image/png", png)), MEMBER, null).andExpect(status().isOk())).get("id").asLong();
        RichBodyMedia row = media.findById(id).orElseThrow();
        row.attach(file, LocalDateTime.now());
        media.saveAndFlush(row);
        return id;
    }
    private List<String> paths(long file) {
        return List.of("/api/files/" + file, "/api/files/" + file + "/download", "/api/files/" + file + "/inline",
                "/api/files/" + file + "/attachments/" + attachment(file) + "/download");
    }
    private long attachment(long file) {
        return em.createQuery("select a.id from ArchiveAttachment a where a.archiveFileId = :id", Long.class).setParameter("id", file).getSingleResult();
    }
    private void assertReadable(String who, long file, long mediaId) throws Exception {
        for (String path : paths(file)) assertThat(code(get(path), who)).as("%s %s", who, path).isEqualTo(200);
        assertThat(code(get("/api/rich-media/" + mediaId), who)).as("%s media", who).isEqualTo(200);
        assertThat(ids(get("/api/files"), who)).contains(file);
        assertThat(body(send(get("/api/mobile/v1/home"), who, null)).path("quickFiles").toString()).contains("\"id\":" + file + ",");
    }
    /** The same places, all closed: the file is not in any list and looks like one that does not exist. */
    private void assertClosed(String who, long file, long mediaId) throws Exception {
        for (String path : paths(file)) assertThat(code(get(path), who)).as("%s %s", who, path).isEqualTo(404);
        assertThat(code(get("/api/rich-media/" + mediaId), who)).as("%s media", who).isEqualTo(404);
        assertThat(ids(get("/api/files"), who)).doesNotContain(file);
        if (who == null) return;
        assertThat(body(send(get("/api/mobile/v1/home"), who, null)).path("quickFiles").toString()).doesNotContain("\"id\":" + file + ",");
        assertThat(code(get("/api/files?studyGroupId=" + groupId), who)).isEqualTo(403);
    }
    private List<Long> ids(AbstractMockHttpServletRequestBuilder<?> request, String who) throws Exception {
        List<Long> found = new java.util.ArrayList<>();
        body(send(request, who, null).andExpect(status().isOk())).forEach(file -> found.add(file.get("id").asLong()));
        return found;
    }
    private int code(AbstractMockHttpServletRequestBuilder<?> request, String who) throws Exception { return send(request, who, null).andReturn().getResponse().getStatus(); }
    private int code(Supplier<ResultActions> request) { return request.get().andReturn().getResponse().getStatus(); }
    private ResultActions call(AbstractMockHttpServletRequestBuilder<?> request, JsonNode content) {
        try { return send(request, caller, content); } catch (Exception e) { throw new IllegalStateException(e); }
    }
    private void tie(long round) {
        GroupEvent event = new GroupEvent();
        event.setGroupId(groupId);
        event.setTitle("확정된 모임");
        event.setStartsAt(today.atTime(19, 30));
        event.setStudySessionId(round);
        events.saveAndFlush(event);
    }
    private long statements() throws Exception {
        Statistics statistics = em.getEntityManagerFactory().unwrap(SessionFactory.class).getStatistics();
        em.flush();
        em.clear();
        statistics.clear();
        mvc.perform(get("/api/study-groups").cookie(cookie(MEMBER))).andExpect(status().isOk());
        return statistics.getPrepareStatementCount();
    }
    private JsonNode body(ResultActions result) throws Exception { return json.readTree(result.andReturn().getResponse().getContentAsByteArray()); }
    private Cookie cookie(String studentId) { return new Cookie("token", tokens.generateToken(studentId, 0)); }
    private JsonNode card(String who) throws Exception {
        for (JsonNode card : body(send(get("/api/study-groups"), who, null).andExpect(status().isOk()))) if (card.get("id").asLong() == groupId) return card;
        throw new AssertionError("the study is not listed for " + who);
    }

    private ResultActions send(AbstractMockHttpServletRequestBuilder<?> request, String who, JsonNode content) throws Exception {
        if (who != null) request.cookie(cookie(who));
        if (content != null) request.contentType(MediaType.APPLICATION_JSON).content(content.toString());
        // Each request reads what the last one stored, as in production, not what this test still holds in memory.
        em.flush();
        em.clear();
        ResultActions result = mvc.perform(request.header("Origin", ORIGIN));
        em.flush();
        return result;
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
        member.setName("이름 " + id);
        member.setEmail(id + "@example.com");
        member.setEmailVerified(true);
        member.setPassword("unused");
        member.setRole(role);
        members.saveAndFlush(member);
    }
}
