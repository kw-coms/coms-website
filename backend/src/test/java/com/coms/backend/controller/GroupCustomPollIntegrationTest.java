package com.coms.backend.controller;

import com.coms.backend.domain.Member;
import com.coms.backend.domain.Notification;
import com.coms.backend.repository.MemberRepository;
import com.coms.backend.repository.NotificationRepository;
import com.coms.backend.security.JwtTokenProvider;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import jakarta.servlet.http.Cookie;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.transaction.annotation.Transactional;

import java.nio.charset.StandardCharsets;
import java.time.LocalDate;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest(properties = {
        "jwt.secret=test-secret-key-with-at-least-32-chars",
        "cors.allowed-origins=https://coms.kw.ac.kr",
        "spring.datasource.url=jdbc:h2:mem:group-custom-poll-test;MODE=PostgreSQL;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1",
        "storage.location=./build/test-uploads/group-custom-poll"
})
@AutoConfigureMockMvc
@Transactional
class GroupCustomPollIntegrationTest {
    private static final String ORIGIN = "https://coms.kw.ac.kr";
    private static final String LEADER = "2026121001";
    private static final String MEMBER = "2026121002";
    private static final String OTHER = "2026121003";
    private static final String ASSOCIATE = "2026121004";
    private static final String OFFICER = "2026121005";
    private static final String PENDING_ID = "2026121006";
    @Autowired MockMvc mvc;
    @Autowired JwtTokenProvider tokens;
    @Autowired MemberRepository members;
    @Autowired NotificationRepository notifications;
    @Autowired com.coms.backend.service.CalendarFeedService feeds;
    @Autowired com.coms.backend.service.BannedStudentService banned;
    @Autowired com.coms.backend.service.MeetingPollService polls;
    @Autowired com.coms.backend.repository.GroupEventRepository eventRows;
    @Autowired com.coms.backend.repository.StudyGroupMemberRepository memberRows;
    @Autowired com.coms.backend.repository.MeetingPollAvailabilityRepository answerRows;
    @jakarta.persistence.PersistenceContext jakarta.persistence.EntityManager em;
    private final ObjectMapper json = new ObjectMapper();

    @BeforeEach void setUp() {
        save(LEADER, Member.Role.USER);
        save(MEMBER, Member.Role.USER);
        save(OTHER, Member.Role.USER);
        save(ASSOCIATE, Member.Role.ASSOCIATE);
        save(OFFICER, Member.Role.ADMIN);
    }

    @Test void clubOpensImmediatelyForFullMembersButStudyStillNeedsAProposal() throws Exception {
        assertThat(body(open(LEADER, "CLUB", false, "{}")).get("status").asText()).isEqualTo("RECRUITING");
        assertThat(body(open(LEADER, "STUDY", false, "{}")).get("status").asText()).isEqualTo("PROPOSED");
        assertThat(body(open(OFFICER, "STUDY", true, "{}")).get("status").asText()).isEqualTo("RECRUITING");
        mvc.perform(post("/api/study-groups").cookie(cookie(ASSOCIATE)).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content(write("CLUB", "{}"))).andExpect(status().isForbidden());
        JsonNode view = body(open(LEADER, "CLUB", false, "{}"));
        assertThat(view.get("joinMode").asText()).isEqualTo("APPROVAL");
        assertThat(view.get("leaderStudentId").asText()).isEqualTo(LEADER);
    }

    @Test void approvalIsTheDefaultAndOpenJoinsInstantlyUpToCapacity() throws Exception {
        long approval = id(open(LEADER, "CLUB", false, "{\"capacity\":2}"));
        join(approval, MEMBER, null).andExpect(status().isOk()).andExpect(jsonPath("$.status").value("PENDING"));
        long open = id(open(LEADER, "CLUB", false, "{\"joinMode\":\"OPEN\",\"capacity\":2}"));
        join(open, MEMBER, null).andExpect(status().isOk()).andExpect(jsonPath("$.status").value("APPROVED"));
        join(open, OTHER, null).andExpect(status().isConflict());
    }

    @Test void inviteCodeIsRequiredHiddenFromMembersAndRotates() throws Exception {
        JsonNode created = body(open(LEADER, "CLUB", false, "{\"joinMode\":\"INVITE\"}"));
        long id = created.get("id").asLong();
        String code = created.get("inviteCode").asText();
        assertThat(code).hasSizeGreaterThanOrEqualTo(30);
        join(id, MEMBER, null).andExpect(status().isForbidden());
        join(id, MEMBER, "wrong").andExpect(status().isForbidden());
        join(id, MEMBER, code).andExpect(status().isOk()).andExpect(jsonPath("$.status").value("APPROVED"));
        mvc.perform(get("/api/study-groups/{id}", id).cookie(cookie(MEMBER))).andExpect(jsonPath("$.inviteCode").doesNotExist());
        mvc.perform(post("/api/study-groups/{id}/invite-code", id).cookie(cookie(MEMBER)).header("Origin", ORIGIN)).andExpect(status().isForbidden());
        String next = body(mvc.perform(post("/api/study-groups/{id}/invite-code", id).cookie(cookie(LEADER)).header("Origin", ORIGIN))
                .andExpect(status().isOk())).get("inviteCode").asText();
        assertThat(next).isNotEqualTo(code);
        join(id, OTHER, code).andExpect(status().isForbidden());
        join(id, OTHER, next).andExpect(status().isOk());
    }

    @Test void scheduleLevelUrlAndRoadmapAreValidatedAndStudyOnlyWhereItApplies() throws Exception {
        JsonNode ok = body(open(LEADER, "CLUB", false, "{\"scheduleDays\":[\"WED\",\"MON\"],\"startTime\":\"19:30\",\"place\":\"동아리방\","
                + "\"onlineUrl\":\"https://meet.example.com/room\",\"level\":\"BEGINNER\"}"));
        assertThat(ok.get("scheduleDays")).extracting(JsonNode::asText).containsExactly("MON", "WED");
        assertThat(ok.get("startTime").asText()).isEqualTo("19:30");
        assertThat(ok.get("level").asText()).isEqualTo("BEGINNER");
        assertThat(ok.get("schedule").asText()).isEqualTo("매주 월·수 19:30");
        for (String bad : new String[] {"{\"onlineUrl\":\"http://meet.example.com\"}", "{\"onlineUrl\":\"javascript:alert(1)\"}",
                "{\"onlineUrl\":\"https://a b\"}", "{\"scheduleDays\":[\"FUNDAY\"]}", "{\"startTime\":\"25:00\"}",
                "{\"level\":\"GOD\"}", "{\"roadmapNodeId\":\"web\"}"}) {
            mvc.perform(post("/api/study-groups").cookie(cookie(LEADER)).header("Origin", ORIGIN)
                    .contentType(MediaType.APPLICATION_JSON).content(write("CLUB", bad))).andExpect(status().isBadRequest());
        }
        JsonNode study = body(open(LEADER, "STUDY", false, "{\"roadmapNodeId\":\"web\"}"));
        assertThat(study.get("roadmapNodeId").asText()).isEqualTo("web");
        mvc.perform(post("/api/study-groups").cookie(cookie(LEADER)).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content(write("STUDY", "{\"roadmapNodeId\":\"no-such-course\"}"))).andExpect(status().isBadRequest());
    }

    @Test void officersCanHideAGroupFromEveryoneElse() throws Exception {
        long id = id(open(LEADER, "CLUB", false, "{\"joinMode\":\"OPEN\"}"));
        mvc.perform(get("/api/study-groups").param("kind", "CLUB").cookie(cookie(OTHER))).andExpect(jsonPath("$.length()").value(1));
        mvc.perform(put("/api/study-groups/{id}/hidden", id).cookie(cookie(LEADER)).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content("{\"hidden\":true}")).andExpect(status().isForbidden());
        mvc.perform(put("/api/study-groups/{id}/hidden", id).cookie(cookie(OFFICER)).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content("{\"hidden\":true}")).andExpect(status().isOk());
        mvc.perform(get("/api/study-groups").param("kind", "CLUB").cookie(cookie(OTHER))).andExpect(jsonPath("$.length()").value(0));
        mvc.perform(get("/api/study-groups").param("kind", "CLUB").cookie(cookie(OFFICER))).andExpect(jsonPath("$.length()").value(1));
        mvc.perform(get("/api/study-groups/{id}", id).cookie(cookie(OTHER))).andExpect(status().isNotFound());
        join(id, OTHER, null).andExpect(status().isConflict());
    }

    @Test void groupPollIsPrivateConfirmsOnceAndNotifiesMembers() throws Exception {
        long id = id(open(LEADER, "CLUB", false, "{\"joinMode\":\"OPEN\",\"place\":\"동아리방\"}"));
        join(id, MEMBER, null).andExpect(status().isOk());
        LocalDate day = LocalDate.now().plusDays(3);
        String poll = "{\"title\":\"다음 모임\",\"dates\":[\"" + day + "\"],\"startMinute\":1080,\"endMinute\":1260}";
        mvc.perform(post("/api/study-groups/{id}/polls", id).cookie(cookie(MEMBER)).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content(poll)).andExpect(status().isForbidden());
        long pollId = body(mvc.perform(post("/api/study-groups/{id}/polls", id).cookie(cookie(LEADER)).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content(poll)).andExpect(status().isCreated())).get("poll").get("id").asLong();
        // invisible outside the group, and absent from the general /meet list
        mvc.perform(get("/api/meeting-polls/{id}", pollId).cookie(cookie(OTHER))).andExpect(status().isNotFound());
        mvc.perform(put("/api/meeting-polls/{id}/availability", pollId).cookie(cookie(OTHER)).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content("{\"slots\":\"111111\"}")).andExpect(status().isNotFound());
        mvc.perform(get("/api/meeting-polls").cookie(cookie(MEMBER))).andExpect(jsonPath("$.length()").value(0));
        mvc.perform(get("/api/study-groups/{id}/polls", id).cookie(cookie(OTHER))).andExpect(status().isNotFound());
        mvc.perform(get("/api/study-groups/{id}/polls", id).cookie(cookie(MEMBER))).andExpect(jsonPath("$.length()").value(1));
        mvc.perform(put("/api/meeting-polls/{id}/availability", pollId).cookie(cookie(MEMBER)).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content("{\"slots\":\"000111\"}")).andExpect(status().isOk());
        mvc.perform(get("/api/study-groups/{id}/polls", id).cookie(cookie(MEMBER))).andExpect(jsonPath("$[0].participantCount").value(1));
        String confirm = "{\"date\":\"" + day + "\",\"startMinute\":1170}";
        mvc.perform(post("/api/study-groups/{id}/polls/{p}/confirm", id, pollId).cookie(cookie(MEMBER)).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content(confirm)).andExpect(status().isForbidden());
        mvc.perform(post("/api/study-groups/{id}/polls/{p}/confirm", id, pollId).cookie(cookie(LEADER)).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content("{\"date\":\"" + day + "\",\"startMinute\":1260}")).andExpect(status().isBadRequest());
        mvc.perform(post("/api/study-groups/{id}/polls/{p}/confirm", id, pollId).cookie(cookie(LEADER)).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content(confirm)).andExpect(status().isCreated())
                .andExpect(jsonPath("$.title").value("다음 모임")).andExpect(jsonPath("$.place").value("동아리방"))
                .andExpect(jsonPath("$.startsAt").value(day + "T19:30:00"));
        mvc.perform(post("/api/study-groups/{id}/polls/{p}/confirm", id, pollId).cookie(cookie(LEADER)).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content(confirm)).andExpect(status().isConflict());
        mvc.perform(put("/api/meeting-polls/{id}/availability", pollId).cookie(cookie(MEMBER)).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content("{\"slots\":\"111111\"}")).andExpect(status().isConflict());
        mvc.perform(get("/api/study-groups/{id}/events", id).cookie(cookie(MEMBER))).andExpect(jsonPath("$.length()").value(1));
        mvc.perform(get("/api/study-groups/{id}/events", id).cookie(cookie(OTHER))).andExpect(status().isNotFound());
        assertThat(notifications.findTop30ByRecipientStudentIdOrderByCreatedAtDesc(MEMBER))
                .anyMatch(n -> n.getType() == Notification.Type.STUDY_ACTIVITY && n.getMessage().contains("다음 모임"));
        // 명세 변경: a CLUB gets a round for the confirmed meeting too, so attendance works
        mvc.perform(get("/api/study-groups/{id}/sessions", id).cookie(cookie(LEADER))).andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(1));
    }

    @Test void confirmingAStudyPollAlsoCreatesTheRound() throws Exception {
        long id = id(open(OFFICER, "STUDY", true, "{\"leaderStudentId\":\"" + LEADER + "\",\"joinMode\":\"OPEN\"}"));
        join(id, MEMBER, null).andExpect(status().isOk());
        LocalDate day = LocalDate.now().plusDays(2);
        long pollId = body(mvc.perform(post("/api/study-groups/{id}/polls", id).cookie(cookie(LEADER)).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content("{\"title\":\"1회차\",\"dates\":[\"" + day + "\"],\"startMinute\":600,\"endMinute\":720}"))
                .andExpect(status().isCreated())).get("poll").get("id").asLong();
        mvc.perform(post("/api/study-groups/{id}/polls/{p}/confirm", id, pollId).cookie(cookie(LEADER)).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content("{\"date\":\"" + day + "\",\"startMinute\":600}")).andExpect(status().isCreated());
        mvc.perform(get("/api/study-groups/{id}/sessions", id).cookie(cookie(MEMBER))).andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(1)).andExpect(jsonPath("$[0].date").value(day.toString()))
                .andExpect(jsonPath("$[0].roundNo").value(1));
    }

    @Test void ordinaryMeetPollsKeepWorking() throws Exception {
        LocalDate day = LocalDate.now().plusDays(5);
        mvc.perform(post("/api/meeting-polls").cookie(cookie(MEMBER)).header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON)
                .content("{\"title\":\"밥약\",\"dates\":[\"" + day + "\"],\"startMinute\":600,\"endMinute\":660}"))
                .andExpect(status().isCreated()).andExpect(jsonPath("$.poll.studyGroupId").doesNotExist());
        mvc.perform(get("/api/meeting-polls").cookie(cookie(OTHER))).andExpect(jsonPath("$.length()").value(1))
                .andExpect(jsonPath("$[0].title").value("밥약"));
    }

    @Test void purgingThePollCreatorKeepsTheConfirmedEvent() throws Exception {
        long id = id(open(LEADER, "CLUB", false, "{}"));
        LocalDate day = LocalDate.now().plusDays(3);
        long pollId = body(mvc.perform(post("/api/study-groups/{id}/polls", id).cookie(cookie(LEADER)).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content("{\"title\":\"t\",\"dates\":[\"" + day + "\"],\"startMinute\":600,\"endMinute\":660}"))
                .andExpect(status().isCreated())).get("poll").get("id").asLong();
        mvc.perform(post("/api/study-groups/{id}/polls/{p}/confirm", id, pollId).cookie(cookie(LEADER)).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content("{\"date\":\"" + day + "\",\"startMinute\":600}")).andExpect(status().isCreated());
        polls.deleteDataForMember(LEADER);
        em.flush();
        em.clear();
        assertThat(eventRows.findAll()).filteredOn(e -> e.getGroupId().equals(id)).hasSize(1).allMatch(e -> e.getSourcePollId() == null);
    }

    @Test void onlineUrlReachesOnlyParticipants() throws Exception {
        String url = "https://meet.example.com/private-room";
        long id = id(open(LEADER, "CLUB", false, "{\"onlineUrl\":\"" + url + "\"}"));
        join(id, MEMBER, null).andExpect(status().isOk());
        mvc.perform(put("/api/study-groups/{id}/members/{sid}", id, MEMBER).cookie(cookie(LEADER)).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content("{\"approved\":true}")).andExpect(status().isOk());
        join(id, OTHER, null).andExpect(status().isOk()); // approval mode: stays pending
        save("2026121006", Member.Role.USER);
        // Spec change (PR #679 review): the address goes to actual participants only, not to officers outside the group.
        for (String hidden : new String[] {"2026121006", OTHER, ASSOCIATE, OFFICER}) {
            mvc.perform(get("/api/study-groups/{id}", id).cookie(cookie(hidden))).andExpect(status().isOk())
                    .andExpect(jsonPath("$.onlineUrl").doesNotExist());
        }
        for (String shown : new String[] {MEMBER, LEADER}) {
            mvc.perform(get("/api/study-groups/{id}", id).cookie(cookie(shown))).andExpect(jsonPath("$.onlineUrl").value(url));
        }
        // no other response leaks it: list cards and guests
        String list = mvc.perform(get("/api/study-groups").param("kind", "CLUB")).andReturn().getResponse().getContentAsString();
        assertThat(list).doesNotContain("private-room");
        assertThat(mvc.perform(get("/api/study-groups").param("kind", "CLUB").cookie(cookie(MEMBER))).andReturn().getResponse().getContentAsString())
                .doesNotContain("private-room");
    }

    private long clubWithPoll(String joinMode, LocalDate day) throws Exception {
        long id = id(open(LEADER, "CLUB", false, "{\"joinMode\":\"" + joinMode + "\"}"));
        mvc.perform(post("/api/study-groups/{id}/polls", id).cookie(cookie(LEADER)).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content("{\"title\":\"t\",\"dates\":[\"" + day + "\"],\"startMinute\":600,\"endMinute\":660}")).andExpect(status().isCreated());
        return id;
    }

    private long onlyPollOf(long groupId) { return polls.listForGroup(groupId, LEADER).get(0).id(); }

    private void expectShutOut(long id, long pollId, String who, LocalDate day) throws Exception {
        mvc.perform(get("/api/study-groups/{id}/polls", id).cookie(cookie(who))).andExpect(status().isNotFound());
        mvc.perform(get("/api/study-groups/{id}/events", id).cookie(cookie(who))).andExpect(status().isNotFound());
        mvc.perform(get("/api/meeting-polls/{p}", pollId).cookie(cookie(who))).andExpect(status().isNotFound());
        mvc.perform(put("/api/meeting-polls/{p}/availability", pollId).cookie(cookie(who)).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content("{\"slots\":\"11\"}")).andExpect(status().isNotFound());
        mvc.perform(delete("/api/meeting-polls/{p}/availability", pollId).cookie(cookie(who)).header("Origin", ORIGIN)).andExpect(status().isNotFound());
        mvc.perform(delete("/api/meeting-polls/{p}", pollId).cookie(cookie(who)).header("Origin", ORIGIN)).andExpect(status().isNotFound());
        mvc.perform(post("/api/study-groups/{id}/polls", id).cookie(cookie(who)).header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON)
                .content("{\"title\":\"x\",\"dates\":[\"" + day + "\"],\"startMinute\":600,\"endMinute\":660}")).andExpect(status().isNotFound());
        mvc.perform(post("/api/study-groups/{id}/polls/{p}/confirm", id, pollId).cookie(cookie(who)).header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON)
                .content("{\"date\":\"" + day + "\",\"startMinute\":600}")).andExpect(status().isNotFound());
    }

    @Test void officersOutsideThePendingRemovedAndDemotedAreShutOutOfPollsAndEvents() throws Exception {
        LocalDate day = LocalDate.now().plusDays(3);
        long id = clubWithPoll("OPEN", day);
        long pollId = onlyPollOf(id);
        save("2026121007", Member.Role.ADMIN); // pending officer: needs approval in an approval group
        save("2026121008", Member.Role.ADMIN); // removed officer
        expectShutOut(id, pollId, OFFICER, day);
        join(id, "2026121008", null).andExpect(status().isOk());
        mvc.perform(delete("/api/study-groups/{id}/members/{sid}", id, "2026121008").cookie(cookie(LEADER)).header("Origin", ORIGIN)).andExpect(status().isNoContent());
        expectShutOut(id, pollId, "2026121008", day);
        join(id, MEMBER, null).andExpect(status().isOk());
        Member demoted = members.findByStudentId(MEMBER).orElseThrow();
        demoted.setRole(Member.Role.ASSOCIATE);
        members.saveAndFlush(demoted);
        expectShutOut(id, pollId, MEMBER, day);
        long approval = id(open(LEADER, "CLUB", false, "{}"));
        join(approval, "2026121007", null).andExpect(jsonPath("$.status").value("PENDING"));
        mvc.perform(post("/api/study-groups/{id}/polls", approval).cookie(cookie("2026121007")).header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON)
                .content("{\"title\":\"x\",\"dates\":[\"" + day + "\"],\"startMinute\":600,\"endMinute\":660}")).andExpect(status().isNotFound());
        mvc.perform(get("/api/study-groups/{id}/polls", approval).cookie(cookie("2026121007"))).andExpect(status().isNotFound());
    }

    @Test void onlyTheCurrentLeaderManagesPollsEvenAnotherMemberOrThePresident() throws Exception {
        LocalDate day = LocalDate.now().plusDays(3);
        long id = clubWithPoll("OPEN", day);
        long pollId = onlyPollOf(id);
        join(id, MEMBER, null).andExpect(status().isOk());
        mvc.perform(delete("/api/meeting-polls/{p}", pollId).cookie(cookie(MEMBER)).header("Origin", ORIGIN)).andExpect(status().isForbidden());
        mvc.perform(delete("/api/meeting-polls/{p}", pollId).cookie(cookie(OFFICER)).header("Origin", ORIGIN)).andExpect(status().isNotFound());
        mvc.perform(delete("/api/meeting-polls/{p}", pollId).cookie(cookie(LEADER)).header("Origin", ORIGIN)).andExpect(status().isNoContent());
    }

    @Test void aRemovedMemberStaysOutUntilRestoredAndTheInviteCodeAndAnswersFollow() throws Exception {
        LocalDate day = LocalDate.now().plusDays(3);
        long id = clubWithPoll("INVITE", day);
        long pollId = onlyPollOf(id);
        String code = body(mvc.perform(get("/api/study-groups/{id}", id).cookie(cookie(LEADER)))).get("inviteCode").asText();
        join(id, MEMBER, code).andExpect(status().isOk());
        mvc.perform(put("/api/meeting-polls/{p}/availability", pollId).cookie(cookie(MEMBER)).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content("{\"slots\":\"11\"}")).andExpect(status().isOk());
        assertThat(answerRows.findByPollIdIn(java.util.List.of(pollId))).hasSize(1);
        mvc.perform(delete("/api/study-groups/{id}/members/{sid}", id, MEMBER).cookie(cookie(LEADER)).header("Origin", ORIGIN)).andExpect(status().isNoContent());
        assertThat(answerRows.findByPollIdIn(java.util.List.of(pollId))).isEmpty();
        String next = body(mvc.perform(get("/api/study-groups/{id}", id).cookie(cookie(LEADER)))).get("inviteCode").asText();
        assertThat(next).isNotEqualTo(code);
        join(id, MEMBER, code).andExpect(status().isForbidden());
        join(id, MEMBER, next).andExpect(status().isForbidden()); // the new code does not let a removed member back either
        mvc.perform(delete("/api/study-groups/{id}/members/me", id).cookie(cookie(MEMBER)).header("Origin", ORIGIN)).andExpect(status().isForbidden());
        assertThat(memberRows.findByGroupIdAndStudentId(id, MEMBER).orElseThrow().getStatus().name()).isEqualTo("REMOVED");
        mvc.perform(post("/api/study-groups/{id}/members/{sid}/restore", id, MEMBER).cookie(cookie(MEMBER)).header("Origin", ORIGIN)).andExpect(status().isForbidden());
        mvc.perform(post("/api/study-groups/{id}/members/{sid}/restore", id, MEMBER).cookie(cookie(LEADER)).header("Origin", ORIGIN))
                .andExpect(status().isOk()).andExpect(jsonPath("$.status").value("APPROVED"));
        mvc.perform(get("/api/study-groups/{id}/polls", id).cookie(cookie(MEMBER))).andExpect(status().isOk());
        // an open group refuses a removed member as well
        long open = id(open(LEADER, "CLUB", false, "{\"joinMode\":\"OPEN\"}"));
        join(open, OTHER, null).andExpect(status().isOk());
        mvc.perform(delete("/api/study-groups/{id}/members/{sid}", open, OTHER).cookie(cookie(LEADER)).header("Origin", ORIGIN)).andExpect(status().isNoContent());
        join(open, OTHER, null).andExpect(status().isForbidden());
    }

    @Test void leavingDropsTheMembersAnswersAndAnInviteCodeIsNewEachTimeInviteModeStarts() throws Exception {
        LocalDate day = LocalDate.now().plusDays(3);
        long id = clubWithPoll("OPEN", day);
        long pollId = onlyPollOf(id);
        join(id, MEMBER, null).andExpect(status().isOk());
        mvc.perform(put("/api/meeting-polls/{p}/availability", pollId).cookie(cookie(MEMBER)).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content("{\"slots\":\"11\"}")).andExpect(status().isOk());
        mvc.perform(delete("/api/study-groups/{id}/members/me", id).cookie(cookie(MEMBER)).header("Origin", ORIGIN)).andExpect(status().isNoContent());
        assertThat(answerRows.findByPollIdIn(java.util.List.of(pollId))).isEmpty();
        long group = id(open(LEADER, "CLUB", false, "{\"joinMode\":\"INVITE\"}"));
        String first = body(mvc.perform(get("/api/study-groups/{id}", group).cookie(cookie(LEADER)))).get("inviteCode").asText();
        String version = body(mvc.perform(get("/api/study-groups/{id}", group).cookie(cookie(LEADER)))).get("version").asText();
        JsonNode view = body(mvc.perform(put("/api/study-groups/{id}", group).cookie(cookie(LEADER)).header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON)
                .content(write("CLUB", "{\"joinMode\":\"OPEN\",\"version\":" + version + "}"))).andExpect(status().isOk()));
        assertThat(view.has("inviteCode") && !view.get("inviteCode").isNull()).isFalse();
        JsonNode again = body(mvc.perform(put("/api/study-groups/{id}", group).cookie(cookie(LEADER)).header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON)
                .content(write("CLUB", "{\"joinMode\":\"INVITE\",\"version\":" + view.get("version").asText() + "}"))).andExpect(status().isOk()));
        assertThat(again.get("inviteCode").asText()).isNotEqualTo(first);
    }

    @Test void confirmationNotifiesFullMembersOnlyAndLinksByKind() throws Exception {
        LocalDate day = LocalDate.now().plusDays(3);
        long club = clubWithPoll("OPEN", day);
        join(club, MEMBER, null).andExpect(status().isOk());
        join(club, OTHER, null).andExpect(status().isOk());
        Member demoted = members.findByStudentId(OTHER).orElseThrow();
        demoted.setRole(Member.Role.ASSOCIATE);
        members.saveAndFlush(demoted);
        mvc.perform(post("/api/study-groups/{id}/polls/{p}/confirm", club, onlyPollOf(club)).cookie(cookie(LEADER)).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content("{\"date\":\"" + day + "\",\"startMinute\":600}")).andExpect(status().isCreated());
        assertThat(notifications.findTop30ByRecipientStudentIdOrderByCreatedAtDesc(MEMBER))
                .anyMatch(n -> ("/groups/" + club).equals(n.getAcceptUrl()) && n.getMessage().contains("다음 모임"));
        assertThat(notifications.findTop30ByRecipientStudentIdOrderByCreatedAtDesc(OTHER)).isEmpty();
        long study = id(open(OFFICER, "STUDY", true, "{\"leaderStudentId\":\"" + LEADER + "\",\"joinMode\":\"OPEN\"}"));
        join(study, MEMBER, null).andExpect(status().isOk());
        long poll = body(mvc.perform(post("/api/study-groups/{id}/polls", study).cookie(cookie(LEADER)).header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON)
                .content("{\"title\":\"s\",\"dates\":[\"" + day + "\"],\"startMinute\":600,\"endMinute\":660}")).andExpect(status().isCreated())).get("poll").get("id").asLong();
        mvc.perform(post("/api/study-groups/{id}/polls/{p}/confirm", study, poll).cookie(cookie(LEADER)).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content("{\"date\":\"" + day + "\",\"startMinute\":600}")).andExpect(status().isCreated());
        assertThat(notifications.findTop30ByRecipientStudentIdOrderByCreatedAtDesc(MEMBER))
                .anyMatch(n -> ("/study/groups/" + study).equals(n.getAcceptUrl()) && n.getMessage().contains("다음 모임"));
    }

    @Test void editingTheGeneratedRoundMovesTheConfirmedMeetingToo() throws Exception {
        long id = id(open(OFFICER, "STUDY", true, "{\"leaderStudentId\":\"" + LEADER + "\",\"joinMode\":\"OPEN\"}"));
        LocalDate day = LocalDate.now().plusDays(2);
        long poll = body(mvc.perform(post("/api/study-groups/{id}/polls", id).cookie(cookie(LEADER)).header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON)
                .content("{\"title\":\"1회차\",\"dates\":[\"" + day + "\"],\"startMinute\":600,\"endMinute\":720}")).andExpect(status().isCreated())).get("poll").get("id").asLong();
        mvc.perform(post("/api/study-groups/{id}/polls/{p}/confirm", id, poll).cookie(cookie(LEADER)).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content("{\"date\":\"" + day + "\",\"startMinute\":630}")).andExpect(status().isCreated());
        JsonNode round = body(mvc.perform(get("/api/study-groups/{id}/sessions", id).cookie(cookie(LEADER)))).get(0);
        LocalDate moved = day.plusDays(4);
        mvc.perform(put("/api/study-groups/{id}/sessions/{s}", id, round.get("id").asLong()).cookie(cookie(LEADER)).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content("{\"date\":\"" + moved + "\",\"topic\":\"옮긴 회차\",\"version\":" + round.get("version").asLong() + "}"))
                .andExpect(status().isOk());
        mvc.perform(get("/api/study-groups/{id}/events", id).cookie(cookie(LEADER))).andExpect(jsonPath("$[0].startsAt").value(moved + "T10:30:00"))
                .andExpect(jsonPath("$[0].title").value("옮긴 회차"));
    }

    /** Creates a group, a poll with one day, confirms 19:30 at 동아리방 and returns {groupId, roundId}. */
    private long[] confirmed(String kind, LocalDate day) throws Exception {
        long id = id(open(OFFICER, kind, true, "{\"leaderStudentId\":\"" + LEADER + "\",\"joinMode\":\"OPEN\",\"place\":\"동아리방\"}"));
        join(id, MEMBER, null).andExpect(status().isOk());
        long pollId = body(mvc.perform(post("/api/study-groups/{id}/polls", id).cookie(cookie(LEADER)).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content("{\"title\":\"다음 모임\",\"dates\":[\"" + day + "\"],\"startMinute\":1080,\"endMinute\":1260}"))
                .andExpect(status().isCreated())).get("poll").get("id").asLong();
        mvc.perform(post("/api/study-groups/{id}/polls/{p}/confirm", id, pollId).cookie(cookie(LEADER)).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content("{\"date\":\"" + day + "\",\"startMinute\":1170}")).andExpect(status().isCreated());
        long round = body(mvc.perform(get("/api/study-groups/{id}/sessions", id).cookie(cookie(LEADER)))).get(0).get("id").asLong();
        return new long[]{id, round};
    }

    @Test void aConfirmedClubMeetingIsInTheMembersFeedButNotOutsidersOrThePublicFeed() throws Exception {
        LocalDate day = LocalDate.now().plusDays(3);
        long club = confirmed("CLUB", day)[0];
        String feed = feeds.memberFeed(feeds.rotate(MEMBER)).orElseThrow();
        String stamp = day.toString().replace("-", "");
        assertThat(feed).contains("SUMMARY:[그룹] 다음 모임", "DTSTART;TZID=Asia/Seoul:" + stamp + "T193000",
                "DTEND;TZID=Asia/Seoul:" + stamp + "T213000", "LOCATION:동아리방")
                .containsOnlyOnce("SUMMARY:[그룹] 다음 모임").doesNotContain("UID:study-");
        assertThat(feeds.memberFeed(feeds.rotate(LEADER)).orElseThrow()).contains("UID:group-event-");
        assertThat(feeds.memberFeed(feeds.rotate(OTHER)).orElseThrow()).doesNotContain("다음 모임");
        assertThat(feeds.memberFeed(feeds.rotate(ASSOCIATE)).orElseThrow()).doesNotContain("다음 모임");
        assertThat(feeds.publicFeed()).doesNotContain("다음 모임");
        assertThat(eventRows.findByGroupIdIn(java.util.List.of(club))).hasSize(1).allMatch(e -> e.getStudySessionId() != null);
    }

    @Test void aConfirmedStudyMeetingAppearsOnceAsATimedEvent() throws Exception {
        String feed = feeds.memberFeed(feeds.rotate(MEMBER)).orElseGet(() -> "");
        assertThat(feed).doesNotContain("다음 모임");
        confirmed("STUDY", LocalDate.now().plusDays(3));
        feed = feeds.memberFeed(feeds.rotate(MEMBER)).orElseThrow();
        assertThat(feed).containsOnlyOnce("다음 모임").contains("UID:group-event-").doesNotContain("UID:study-").contains("T193000");
    }

    @Test void clubLeaderRunsAttendanceAndAMemberChecksIn() throws Exception {
        long[] ids = confirmed("CLUB", LocalDate.now().plusDays(3));
        long group = ids[0];
        long round = ids[1];
        JsonNode view = body(mvc.perform(get("/api/study-groups/{id}/sessions/{s}", group, round).cookie(cookie(LEADER))).andExpect(status().isOk()));
        LocalDate today = LocalDate.now();
        mvc.perform(put("/api/study-groups/{id}/sessions/{s}", group, round).cookie(cookie(LEADER)).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content("{\"date\":\"" + today + "\",\"topic\":\"다음 모임\",\"version\":" + view.get("version").asLong() + "}"))
                .andExpect(status().isOk());
        String code = body(mvc.perform(post("/api/study-groups/{id}/sessions/{s}/attendance/open", group, round).cookie(cookie(LEADER))
                .header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON).content("{\"minutes\":30}")).andExpect(status().isOk()))
                .get("attendanceCode").asText();
        mvc.perform(post("/api/attendance/check-in").cookie(cookie(OTHER)).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content("{\"code\":\"" + code + "\"}")).andExpect(status().isNotFound());
        mvc.perform(post("/api/attendance/check-in").cookie(cookie(MEMBER)).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content("{\"code\":\"" + code + "\"}")).andExpect(status().isOk());
        mvc.perform(get("/api/study-groups/{id}/sessions/{s}/attendance/roster", group, round).cookie(cookie(LEADER))).andExpect(status().isOk());
        // everyone outside the room gets 404, officers included; members who are not the leader cannot manage
        String base = "/api/study-groups/" + group;
        String mark = base + "/sessions/" + round + "/attendance/members/" + MEMBER;
        for (String stranger : new String[]{OTHER, OFFICER, ASSOCIATE}) {
            strangerGets404(base, round, stranger);
            mvc.perform(put(mark).cookie(cookie(stranger)).header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON)
                    .content("{\"status\":\"LATE\"}")).andExpect(status().isNotFound());
        }
        mvc.perform(get(base + "/attendance/rates").cookie(cookie(MEMBER))).andExpect(status().isForbidden());
        mvc.perform(get(base + "/attendance/rates").cookie(cookie(LEADER))).andExpect(status().isOk());
        // a pending applicant is an outsider too
        save(PENDING_ID, Member.Role.USER);
        join(group, PENDING_ID, null);
        memberRows.findByGroupIdAndStudentId(group, PENDING_ID).orElseThrow().setStatus(com.coms.backend.domain.StudyGroupMember.Status.PENDING);
        memberRows.flush();
        strangerGets404(base, round, PENDING_ID);
        // a former member is an outsider too
        memberRows.findByGroupIdAndStudentId(group, MEMBER).orElseThrow().setStatus(com.coms.backend.domain.StudyGroupMember.Status.REMOVED);
        memberRows.flush();
        strangerGets404(base, round, MEMBER);
        mvc.perform(get("/api/files").param("studyGroupId", String.valueOf(group)).cookie(cookie(MEMBER))).andExpect(status().isNotFound());
    }

    private void strangerGets404(String base, long round, String who) throws Exception {
        for (String path : new String[]{"/sessions", "/sessions/" + round, "/sessions/" + round + "/attendance/roster", "/attendance/rates", "/attendance/rates.csv"}) {
            mvc.perform(get(base + path).cookie(cookie(who))).andExpect(status().isNotFound());
        }
        String body = "{\"date\":\"" + LocalDate.now() + "\",\"topic\":\"x\",\"version\":0}";
        mvc.perform(post(base + "/sessions").cookie(cookie(who)).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content(body)).andExpect(status().isNotFound());
        mvc.perform(put(base + "/sessions/" + round).cookie(cookie(who)).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content(body)).andExpect(status().isNotFound());
        for (String action : new String[]{"open", "close"}) {
            mvc.perform(post(base + "/sessions/" + round + "/attendance/" + action).cookie(cookie(who)).header("Origin", ORIGIN)
                    .contentType(MediaType.APPLICATION_JSON).content("{\"minutes\":30}")).andExpect(status().isNotFound());
        }
    }

    @Test void anAlreadyIssuedFeedAddressLosesGroupEventsWhenTheMemberLeavesIsDemotedOrBanned() throws Exception {
        long group = confirmed("CLUB", LocalDate.now().plusDays(3))[0];
        String token = feeds.rotate(MEMBER);
        assertThat(feeds.memberFeed(token).orElseThrow()).contains("UID:group-event-");
        // demoted
        Member me = members.findByStudentId(MEMBER).orElseThrow();
        me.setRole(Member.Role.ASSOCIATE);
        members.saveAndFlush(me);
        assertThat(feeds.memberFeed(token).orElseThrow()).doesNotContain("UID:group-event-");
        me.setRole(Member.Role.USER);
        members.saveAndFlush(me);
        assertThat(feeds.memberFeed(token).orElseThrow()).contains("UID:group-event-");
        // left the group
        var row = memberRows.findByGroupIdAndStudentId(group, MEMBER).orElseThrow();
        row.setStatus(com.coms.backend.domain.StudyGroupMember.Status.REMOVED);
        memberRows.saveAndFlush(row);
        assertThat(feeds.memberFeed(token).orElseThrow()).doesNotContain("UID:group-event-");
        row.setStatus(com.coms.backend.domain.StudyGroupMember.Status.APPROVED);
        memberRows.saveAndFlush(row);
        // banned: the address itself stops working
        banned.ban(MEMBER, "6H");
        assertThat(feeds.memberFeed(token)).isEmpty();
    }

    @Test void aRoundTiedToAConfirmedMeetingIsHiddenFromAndLockedAgainstOutsideOfficers() throws Exception {
        long id = id(open(OFFICER, "STUDY", true, "{\"leaderStudentId\":\"" + LEADER + "\",\"joinMode\":\"OPEN\"}"));
        LocalDate day = LocalDate.now().plusDays(2);
        long poll = body(mvc.perform(post("/api/study-groups/{id}/polls", id).cookie(cookie(LEADER)).header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON)
                .content("{\"title\":\"1회차\",\"dates\":[\"" + day + "\"],\"startMinute\":600,\"endMinute\":720}")).andExpect(status().isCreated())).get("poll").get("id").asLong();
        mvc.perform(post("/api/study-groups/{id}/polls/{p}/confirm", id, poll).cookie(cookie(LEADER)).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content("{\"date\":\"" + day + "\",\"startMinute\":630}")).andExpect(status().isCreated());
        JsonNode round = body(mvc.perform(get("/api/study-groups/{id}/sessions", id).cookie(cookie(LEADER)))).get(0);
        long rid = round.get("id").asLong();
        String edit = "{\"date\":\"" + day + "\",\"topic\":\"바꿈\",\"version\":" + round.get("version").asLong() + "}";

        mvc.perform(get("/api/study-groups/{id}/sessions", id).cookie(cookie(OFFICER))).andExpect(status().isOk()).andExpect(jsonPath("$.length()").value(0));
        mvc.perform(get("/api/study-groups/{id}/sessions/{s}", id, rid).cookie(cookie(OFFICER))).andExpect(status().isNotFound());
        mvc.perform(put("/api/study-groups/{id}/sessions/{s}", id, rid).cookie(cookie(OFFICER)).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content(edit)).andExpect(status().isNotFound());
        mvc.perform(get("/api/study-groups/{id}/events", id).cookie(cookie(LEADER))).andExpect(jsonPath("$[0].title").value("1회차"));
        mvc.perform(put("/api/study-groups/{id}/sessions/{s}", id, rid).cookie(cookie(LEADER)).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content(edit)).andExpect(status().isOk());
    }

    @Test void aProposedStudyCannotOpenADatePollYet() throws Exception {
        long id = id(open(LEADER, "STUDY", false, "{}"));
        mvc.perform(post("/api/study-groups/{id}/polls", id).cookie(cookie(LEADER)).header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON)
                .content("{\"title\":\"x\",\"dates\":[\"" + LocalDate.now().plusDays(2) + "\"],\"startMinute\":600,\"endMinute\":720}"))
                .andExpect(status().isConflict());
    }

    private ResultActions open(String as, String kind, boolean direct, String extra) throws Exception {
        return mvc.perform(post("/api/study-groups").param("direct", String.valueOf(direct)).cookie(cookie(as)).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content(write(kind, extra)));
    }

    private String write(String kind, String extra) throws Exception {
        ObjectNode node = (ObjectNode) json.readTree("{\"name\":\"그룹\",\"description\":\"소개\",\"topicTags\":[]}");
        node.put("kind", kind);
        node.setAll((ObjectNode) json.readTree(extra));
        return node.toString();
    }

    private ResultActions join(long id, String as, String invite) throws Exception {
        var request = post("/api/study-groups/{id}/join", id).cookie(cookie(as)).header("Origin", ORIGIN);
        if (invite != null) request = request.contentType(MediaType.APPLICATION_JSON).content("{\"invite\":\"" + invite + "\"}");
        return mvc.perform(request);
    }

    private long id(ResultActions result) throws Exception { return body(result).get("id").asLong(); }

    private JsonNode body(ResultActions result) throws Exception {
        return json.readTree(new String(result.andReturn().getResponse().getContentAsByteArray(), StandardCharsets.UTF_8));
    }

    private Cookie cookie(String studentId) { return new Cookie("token", tokens.generateToken(studentId, 0)); }
    private void save(String id, Member.Role role) {
        Member member = new Member();
        member.setStudentId(id);
        member.setName(id);
        member.setEmail(id + "@example.com");
        member.setPassword("test");
        member.setRole(role);
        members.save(member);
    }
}
