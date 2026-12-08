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
    @Autowired MockMvc mvc;
    @Autowired JwtTokenProvider tokens;
    @Autowired MemberRepository members;
    @Autowired NotificationRepository notifications;
    @Autowired com.coms.backend.service.MeetingPollService polls;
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
        mvc.perform(get("/api/study-groups/{id}/polls", id).cookie(cookie(OTHER))).andExpect(status().isForbidden());
        mvc.perform(get("/api/study-groups/{id}/polls", id).cookie(cookie(MEMBER))).andExpect(jsonPath("$.length()").value(1));
        mvc.perform(put("/api/meeting-polls/{id}/availability", pollId).cookie(cookie(MEMBER)).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content("{\"slots\":\"000111\"}")).andExpect(status().isOk());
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
        mvc.perform(get("/api/study-groups/{id}/events", id).cookie(cookie(OTHER))).andExpect(status().isForbidden());
        assertThat(notifications.findTop30ByRecipientStudentIdOrderByCreatedAtDesc(MEMBER))
                .anyMatch(n -> n.getType() == Notification.Type.STUDY_ACTIVITY && n.getMessage().contains("다음 모임"));
        // a CLUB has no rounds
        mvc.perform(get("/api/study-groups/{id}/sessions", id).cookie(cookie(LEADER))).andExpect(status().isNotFound());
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
        mvc.perform(get("/api/study-groups/{id}/events", id).cookie(cookie(OFFICER))).andExpect(status().isOk()).andExpect(jsonPath("$.length()").value(1))
                .andExpect(jsonPath("$[0].pollId").doesNotExist());
    }

    @Test void onlineUrlReachesOnlyParticipants() throws Exception {
        String url = "https://meet.example.com/private-room";
        long id = id(open(LEADER, "CLUB", false, "{\"onlineUrl\":\"" + url + "\"}"));
        join(id, MEMBER, null).andExpect(status().isOk());
        mvc.perform(put("/api/study-groups/{id}/members/{sid}", id, MEMBER).cookie(cookie(LEADER)).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content("{\"approved\":true}")).andExpect(status().isOk());
        join(id, OTHER, null).andExpect(status().isOk()); // approval mode: stays pending
        save("2026121006", Member.Role.USER);
        for (String hidden : new String[] {"2026121006", OTHER, ASSOCIATE}) {
            mvc.perform(get("/api/study-groups/{id}", id).cookie(cookie(hidden))).andExpect(status().isOk())
                    .andExpect(jsonPath("$.onlineUrl").doesNotExist());
        }
        for (String shown : new String[] {MEMBER, LEADER, OFFICER}) {
            mvc.perform(get("/api/study-groups/{id}", id).cookie(cookie(shown))).andExpect(jsonPath("$.onlineUrl").value(url));
        }
        // no other response leaks it: list cards and guests
        String list = mvc.perform(get("/api/study-groups").param("kind", "CLUB")).andReturn().getResponse().getContentAsString();
        assertThat(list).doesNotContain("private-room");
        assertThat(mvc.perform(get("/api/study-groups").param("kind", "CLUB").cookie(cookie(MEMBER))).andReturn().getResponse().getContentAsString())
                .doesNotContain("private-room");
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
