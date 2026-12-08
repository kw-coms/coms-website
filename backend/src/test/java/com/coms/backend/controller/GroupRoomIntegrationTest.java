package com.coms.backend.controller;

import com.coms.backend.domain.Member;
import com.coms.backend.domain.Notification;
import com.coms.backend.repository.MemberRepository;
import com.coms.backend.repository.NotificationRepository;
import com.coms.backend.security.JwtTokenProvider;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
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

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest(properties = {
        "jwt.secret=test-secret-key-with-at-least-32-chars",
        "cors.allowed-origins=https://coms.kw.ac.kr",
        "spring.datasource.url=jdbc:h2:mem:group-room-test;MODE=PostgreSQL;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1",
        "storage.location=./build/test-uploads/group-room"
})
@AutoConfigureMockMvc
@Transactional
class GroupRoomIntegrationTest {
    private static final String ORIGIN = "https://coms.kw.ac.kr";
    private static final String LEADER = "2026120801";
    private static final String MEMBER = "2026120802";
    private static final String PENDING = "2026120803";
    private static final String OUTSIDER = "2026120804";
    private static final String OFFICER = "2026120805";
    private static final String SPAMMER = "2026120806";
    @Autowired MockMvc mvc;
    @Autowired JwtTokenProvider tokens;
    @Autowired MemberRepository members;
    @Autowired NotificationRepository notifications;
    @Autowired com.coms.backend.repository.GroupMessageRepository messageRows;
    @Autowired com.coms.backend.repository.GroupReadStateRepository reads;
    @Autowired com.coms.backend.repository.GroupNoticeRepository notices;
    @Autowired com.coms.backend.service.GroupRoomService rooms;
    @Autowired com.coms.backend.service.StudyGroupService studies;
    private final ObjectMapper json = new ObjectMapper();

    @BeforeEach void setUp() {
        save(LEADER, Member.Role.USER);
        save(MEMBER, Member.Role.USER);
        save(PENDING, Member.Role.USER);
        save(OUTSIDER, Member.Role.USER);
        save(SPAMMER, Member.Role.USER);
        save(OFFICER, Member.Role.ADMIN);
    }

    @Test void listFiltersByKindAndDefaultsToStudy() throws Exception {
        long study = create("STUDY");
        long club = create("CLUB");
        mvc.perform(get("/api/study-groups")).andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(1)).andExpect(jsonPath("$[0].id").value(study))
                .andExpect(jsonPath("$[0].kind").value("STUDY"));
        mvc.perform(get("/api/study-groups").param("kind", "CLUB")).andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(1)).andExpect(jsonPath("$[0].id").value(club))
                .andExpect(jsonPath("$[0].kind").value("CLUB"));
    }

    @Test void onlyApprovedMembersAndOfficersCanReadOrPostChat() throws Exception {
        long id = create("CLUB");
        join(id, MEMBER, true);
        join(id, PENDING, false);
        mvc.perform(get(messages(id))).andExpect(status().isUnauthorized());
        for (String denied : new String[] {PENDING, OUTSIDER}) {
            mvc.perform(get(messages(id)).cookie(cookie(denied))).andExpect(status().isForbidden());
            say(id, denied, "hi").andExpect(status().isForbidden());
            mvc.perform(get("/api/study-groups/{id}/notices", id).cookie(cookie(denied))).andExpect(status().isForbidden());
        }
        say(id, MEMBER, "안녕하세요").andExpect(status().isCreated());
        say(id, LEADER, "반갑습니다").andExpect(status().isCreated());
        say(id, OFFICER, "운영진입니다").andExpect(status().isCreated());
        mvc.perform(get(messages(id)).cookie(cookie(OFFICER))).andExpect(status().isOk())
                .andExpect(jsonPath("$.messages.length()").value(3));
        // a removed member loses access immediately
        mvc.perform(delete("/api/study-groups/{id}/members/{sid}", id, MEMBER).cookie(cookie(LEADER)).header("Origin", ORIGIN))
                .andExpect(status().isNoContent());
        mvc.perform(get(messages(id)).cookie(cookie(MEMBER))).andExpect(status().isForbidden());
        say(id, MEMBER, "hi").andExpect(status().isForbidden());
    }

    @Test void chatPagesWithCursorsKeepsNewlinesAndTracksUnread() throws Exception {
        long id = create("STUDY");
        join(id, MEMBER, true);
        for (int i = 1; i <= 55; i++) seed(id, "m" + i);
        seed(id, "<b>줄1</b>\n줄2");
        mvc.perform(get("/api/study-groups/{id}", id).cookie(cookie(MEMBER)))
                .andExpect(jsonPath("$.unreadCount").value(56));
        mvc.perform(get("/api/study-groups").cookie(cookie(MEMBER)))
                .andExpect(jsonPath("$[0].unreadCount").value(56));
        JsonNode latest = body(mvc.perform(get(messages(id)).cookie(cookie(MEMBER))).andExpect(status().isOk())).get("messages");
        assertThat(latest).hasSize(50);
        assertThat(latest.get(49).get("body").asText()).isEqualTo("<b>줄1</b>\n줄2");
        assertThat(latest.get(0).get("body").asText()).isEqualTo("m7");
        mvc.perform(get("/api/study-groups/{id}", id).cookie(cookie(MEMBER))).andExpect(jsonPath("$.unreadCount").value(0));
        long oldest = latest.get(0).get("id").asLong();
        JsonNode older = body(mvc.perform(get(messages(id)).param("before", String.valueOf(oldest)).cookie(cookie(MEMBER)))).get("messages");
        assertThat(older).hasSize(6);
        assertThat(older.get(0).get("body").asText()).isEqualTo("m1");
        long newest = latest.get(49).get("id").asLong();
        seed(id, "new");
        JsonNode newer = body(mvc.perform(get(messages(id)).param("after", String.valueOf(newest)).cookie(cookie(MEMBER)))).get("messages");
        assertThat(newer).hasSize(1);
        assertThat(newer.get(0).get("body").asText()).isEqualTo("new");
        assertThat(body(mvc.perform(get(messages(id)).param("after", newer.get(0).get("id").asText()).cookie(cookie(MEMBER)))).get("messages")).isEmpty();
    }

    @Test void softDeleteByAuthorOrManagerOnlyAndEndedGroupIsReadOnly() throws Exception {
        long id = create("CLUB");
        join(id, MEMBER, true);
        join(id, OUTSIDER, true);
        long mine = messageId(say(id, MEMBER, "내 메시지"));
        long other = messageId(say(id, OUTSIDER, "남의 메시지"));
        mvc.perform(delete(messages(id) + "/{m}", other).cookie(cookie(MEMBER)).header("Origin", ORIGIN)).andExpect(status().isForbidden());
        mvc.perform(delete(messages(id) + "/{m}", mine).cookie(cookie(MEMBER)).header("Origin", ORIGIN)).andExpect(status().isNoContent());
        mvc.perform(delete(messages(id) + "/{m}", other).cookie(cookie(LEADER)).header("Origin", ORIGIN)).andExpect(status().isNoContent());
        mvc.perform(get(messages(id)).cookie(cookie(OUTSIDER))).andExpect(jsonPath("$.messages[0].deleted").value(true))
                .andExpect(jsonPath("$.messages[0].body").doesNotExist()).andExpect(jsonPath("$.messages[1].deleted").value(true));
        mvc.perform(post("/api/study-groups/{id}/end", id).cookie(cookie(OFFICER)).header("Origin", ORIGIN)).andExpect(status().isOk());
        say(id, MEMBER, "late").andExpect(status().isConflict());
        mvc.perform(get(messages(id)).cookie(cookie(MEMBER))).andExpect(status().isOk());
    }

    @Test void rateLimitCapsPostsPerMemberAndRejectsBadBodies() throws Exception {
        long id = create("CLUB");
        join(id, SPAMMER, true);
        join(id, OUTSIDER, true);
        say(id, SPAMMER, "  ").andExpect(status().isBadRequest());
        say(id, SPAMMER, "x".repeat(1001)).andExpect(status().isBadRequest());
        for (int i = 0; i < 20; i++) say(id, SPAMMER, "s" + i).andExpect(status().isCreated());
        say(id, SPAMMER, "too many").andExpect(status().isTooManyRequests());
        say(id, OUTSIDER, "others unaffected").andExpect(status().isCreated());
    }

    @Test void noticesAreManagerWritableMemberReadableAndNotifyApprovedMembers() throws Exception {
        long id = create("CLUB");
        join(id, MEMBER, true);
        join(id, PENDING, false);
        String note = "{\"title\":\"첫 모임\",\"body\":\"금요일 7시\",\"pinned\":true}";
        mvc.perform(post("/api/study-groups/{id}/notices", id).cookie(cookie(MEMBER)).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content(note)).andExpect(status().isForbidden());
        long noticeId = body(mvc.perform(post("/api/study-groups/{id}/notices", id).cookie(cookie(LEADER)).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content(note)).andExpect(status().isCreated())).get("id").asLong();
        mvc.perform(post("/api/study-groups/{id}/notices", id).cookie(cookie(OFFICER)).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content("{\"title\":\"일반\",\"body\":\"내용\",\"pinned\":false}"))
                .andExpect(status().isCreated());
        assertThat(notifications.findTop30ByRecipientStudentIdOrderByCreatedAtDesc(MEMBER))
                .anyMatch(n -> n.getType() == Notification.Type.STUDY_ACTIVITY && n.getMessage().contains("첫 모임"));
        assertThat(notifications.findTop30ByRecipientStudentIdOrderByCreatedAtDesc(PENDING)).isEmpty();
        assertThat(notifications.findTop30ByRecipientStudentIdOrderByCreatedAtDesc(LEADER)
                .stream().filter(n -> n.getMessage().contains("첫 모임"))).isEmpty();
        mvc.perform(get("/api/study-groups/{id}/notices", id).cookie(cookie(MEMBER))).andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(2)).andExpect(jsonPath("$[0].pinned").value(true));
        mvc.perform(put("/api/study-groups/{id}/notices/{n}", id, noticeId).cookie(cookie(LEADER)).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content("{\"title\":\"수정\",\"body\":\"본문\",\"pinned\":false}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.title").value("수정"));
        mvc.perform(delete("/api/study-groups/{id}/notices/{n}", id, noticeId).cookie(cookie(MEMBER)).header("Origin", ORIGIN))
                .andExpect(status().isForbidden());
        mvc.perform(delete("/api/study-groups/{id}/notices/{n}", id, noticeId).cookie(cookie(LEADER)).header("Origin", ORIGIN))
                .andExpect(status().isNoContent());
    }

    @Test void memberPurgeDeletesRoomDataAndReadMarksDoNotPassToAReusedStudentId() throws Exception {
        long id = create("CLUB");
        join(id, MEMBER, true);
        seed(id, "리더 글");
        say(id, MEMBER, "내 글").andExpect(status().isCreated());
        mvc.perform(post("/api/study-groups/{id}/notices", id).cookie(cookie(MEMBER)).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content("{\"title\":\"t\",\"body\":\"b\",\"pinned\":false}")).andExpect(status().isForbidden());
        mvc.perform(post("/api/study-groups/{id}/notices", id).cookie(cookie(LEADER)).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content("{\"title\":\"리더 공지\",\"body\":\"b\",\"pinned\":false}")).andExpect(status().isCreated());
        mvc.perform(get(messages(id)).cookie(cookie(MEMBER))).andExpect(status().isOk());
        studies.deleteDataForMember(MEMBER);
        studies.deleteDataForMember(LEADER);
        assertThat(messageRows.findAll().stream().filter(m -> m.getGroupId() == id)).isEmpty();
        assertThat(reads.findAll().stream().filter(r -> r.getGroupId() == id)).isEmpty();
        assertThat(notices.findAll().stream().filter(n -> n.getGroupId() == id)).isEmpty();
        // same student id signs up again: no inherited read position
        members.delete(members.findByStudentId(MEMBER).orElseThrow());
        members.flush();
        save(MEMBER, Member.Role.USER);
        seed(id, "새 글");
        assertThat(rooms.unread(id, MEMBER)).isEqualTo(1);
    }

    @Test void pollReportsMessagesDeletedSinceTheCursor() throws Exception {
        long id = create("CLUB");
        join(id, MEMBER, true);
        long first = messageId(say(id, MEMBER, "지울 글"));
        say(id, MEMBER, "남길 글").andExpect(status().isCreated());
        String cursor = body(mvc.perform(get(messages(id)).cookie(cookie(LEADER)))).get("cursor").asText();
        mvc.perform(get(messages(id)).param("after", "999999").param("since", cursor).cookie(cookie(LEADER)))
                .andExpect(jsonPath("$.deletedIds.length()").value(0));
        mvc.perform(delete(messages(id) + "/{m}", first).cookie(cookie(LEADER)).header("Origin", ORIGIN)).andExpect(status().isNoContent());
        mvc.perform(get(messages(id)).param("after", "999999").param("since", cursor).cookie(cookie(LEADER)))
                .andExpect(jsonPath("$.deletedIds[0]").value(first)).andExpect(jsonPath("$.deletedIds.length()").value(1));
    }

    @Test void clubGroupsHaveNoStudyOnlyApisButStudyGroupsKeepThem() throws Exception {
        long club = create("CLUB");
        long study = create("STUDY");
        join(club, MEMBER, true);
        join(study, MEMBER, true);
        String[] paths = {"/sessions", "/attendance/rates", "/interest", "/course-progress?courseId=web"};
        for (String path : paths) {
            String url = "/api/study-groups/{id}" + path;
            mvc.perform(get(url, club).cookie(cookie(LEADER))).andExpect(status().isNotFound());
            mvc.perform(get(url, club).cookie(cookie(OFFICER))).andExpect(status().isNotFound());
            mvc.perform(get(url, study).cookie(cookie(LEADER))).andExpect(status().isOk());
        }
        mvc.perform(post("/api/study-groups/{id}/sessions", club).cookie(cookie(LEADER)).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content("{\"date\":\"2026-12-10\",\"topic\":\"x\"}")).andExpect(status().isNotFound());
        mvc.perform(put("/api/study-groups/{id}/interest", club).cookie(cookie(MEMBER)).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content("{\"slots\":[]}")).andExpect(status().isNotFound());
        mvc.perform(get("/api/files").param("studyGroupId", String.valueOf(club)).cookie(cookie(MEMBER))).andExpect(status().isNotFound());
    }

    private void seed(long id, String text) {
        var row = new com.coms.backend.domain.GroupMessage();
        row.setGroupId(id);
        row.setAuthorStudentId(LEADER);
        row.setBody(text);
        row.setCreatedAt(java.time.LocalDateTime.now());
        messageRows.saveAndFlush(row);
    }

    private String messages(long id) { return "/api/study-groups/" + id + "/messages"; }

    private ResultActions say(long id, String as, String text) throws Exception {
        return mvc.perform(post(messages(id)).cookie(cookie(as)).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content(json.createObjectNode().put("body", text).toString()));
    }

    private long messageId(ResultActions result) throws Exception { return body(result.andExpect(status().isCreated())).get("id").asLong(); }

    private JsonNode body(ResultActions result) throws Exception {
        return json.readTree(new String(result.andReturn().getResponse().getContentAsByteArray(), StandardCharsets.UTF_8));
    }

    private long create(String kind) throws Exception {
        String content = json.createObjectNode().put("name", "그룹").put("kind", kind).put("leaderStudentId", LEADER).toString();
        return body(mvc.perform(post("/api/study-groups").param("direct", "true").cookie(cookie(OFFICER)).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content(content)).andExpect(status().isCreated())).get("id").asLong();
    }

    private void join(long id, String studentId, boolean approve) throws Exception {
        mvc.perform(post("/api/study-groups/{id}/join", id).cookie(cookie(studentId)).header("Origin", ORIGIN)).andExpect(status().isOk());
        if (approve) mvc.perform(put("/api/study-groups/{id}/members/{sid}", id, studentId).cookie(cookie(LEADER)).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content("{\"approved\":true}")).andExpect(status().isOk());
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
