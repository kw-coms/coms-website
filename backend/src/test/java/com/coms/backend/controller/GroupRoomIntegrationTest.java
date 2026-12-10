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
    private static final String NOTE = "{\"title\":\"첫 모임\",\"body\":\"금요일 7시\",\"pinned\":true}";
    @Autowired MockMvc mvc;
    @Autowired JwtTokenProvider tokens;
    @Autowired MemberRepository members;
    @Autowired NotificationRepository notifications;
    @Autowired com.coms.backend.repository.GroupMessageRepository messageRows;
    @Autowired com.coms.backend.repository.GroupReadStateRepository reads;
    @Autowired com.coms.backend.repository.GroupNoticeRepository notices;
    @Autowired com.coms.backend.service.GroupRoomService rooms;
    @Autowired com.coms.backend.repository.StudyGroupRepository groups;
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

    @Test void onlyLeaderAndApprovedMembersCanReadOrPostEvenOfficersAreNotFound() throws Exception {
        long id = create("CLUB");
        join(id, MEMBER, true);
        join(id, PENDING, false);
        mvc.perform(get(messages(id))).andExpect(status().isUnauthorized());
        for (String denied : new String[] {PENDING, OUTSIDER, OFFICER}) {
            mvc.perform(get(messages(id)).cookie(cookie(denied))).andExpect(status().isNotFound());
            say(id, denied, "hi").andExpect(status().isNotFound());
            mvc.perform(get("/api/study-groups/{id}/notices", id).cookie(cookie(denied))).andExpect(status().isNotFound());
            mvc.perform(post("/api/study-groups/{id}/notices", id).cookie(cookie(denied)).header("Origin", ORIGIN)
                    .contentType(MediaType.APPLICATION_JSON).content(NOTE)).andExpect(status().isNotFound());
        }
        say(id, MEMBER, "안녕하세요").andExpect(status().isCreated());
        say(id, LEADER, "반갑습니다").andExpect(status().isCreated());
        mvc.perform(get(messages(id)).cookie(cookie(MEMBER))).andExpect(status().isOk()).andExpect(jsonPath("$.messages.length()").value(2));
        // a removed member loses access immediately, with the same 404 as a stranger
        mvc.perform(delete("/api/study-groups/{id}/members/{sid}", id, MEMBER).cookie(cookie(LEADER)).header("Origin", ORIGIN))
                .andExpect(status().isNoContent());
        mvc.perform(get(messages(id)).cookie(cookie(MEMBER))).andExpect(status().isNotFound());
        say(id, MEMBER, "hi").andExpect(status().isNotFound());
        // a member who leaves, too
        join(id, SPAMMER, true);
        mvc.perform(delete("/api/study-groups/{id}/members/me", id).cookie(cookie(SPAMMER)).header("Origin", ORIGIN)).andExpect(status().isNoContent());
        mvc.perform(get(messages(id)).cookie(cookie(SPAMMER))).andExpect(status().isNotFound());
    }

    @Test void aDemotedMemberGetsNoRoomAccessUnreadCountOrNoticeNotification() throws Exception {
        long id = create("CLUB");
        join(id, MEMBER, true);
        seed(id, LEADER, "리더 글");
        mvc.perform(get("/api/study-groups").param("kind", "CLUB").cookie(cookie(MEMBER))).andExpect(jsonPath("$[0].unreadCount").value(1));
        Member demoted = members.findByStudentId(MEMBER).orElseThrow();
        demoted.setRole(Member.Role.ASSOCIATE);
        members.saveAndFlush(demoted);
        mvc.perform(get("/api/study-groups").param("kind", "CLUB").cookie(cookie(MEMBER))).andExpect(jsonPath("$[0].unreadCount").doesNotExist());
        mvc.perform(get(messages(id)).cookie(cookie(MEMBER))).andExpect(status().isNotFound());
        notice(id, LEADER, NOTE).andExpect(status().isCreated());
        assertThat(notifications.findTop30ByRecipientStudentIdOrderByCreatedAtDesc(MEMBER).stream().filter(n -> n.getAcceptUrl() != null && n.getAcceptUrl().contains("?notice="))).isEmpty();
    }

    @Test void roomPeopleCarryTheirGenerationForTheNameTagAndATombstoneCarriesNone() throws Exception {
        Member leader = members.findByStudentId(LEADER).orElseThrow();
        leader.setGeneration("58");
        members.saveAndFlush(leader);
        long id = create("CLUB");
        join(id, MEMBER, true);
        notice(id, LEADER, NOTE).andExpect(status().isCreated());
        long said = messageId(say(id, MEMBER, "안녕하세요"));

        // a stored generation wins; MEMBER has none stored, so the student id's admission year gives it (2026 - 1966)
        mvc.perform(get("/api/study-groups/{id}/notices", id).cookie(cookie(MEMBER))).andExpect(status().isOk())
                .andExpect(jsonPath("$.pinned[0].authorProfileId").value(org.hamcrest.Matchers.matchesPattern(com.coms.backend.domain.ProfileIds.PATTERN))).andExpect(jsonPath("$.pinned[0].authorStudentId").doesNotExist()).andExpect(jsonPath("$.pinned[0].authorGeneration").value("58"));
        mvc.perform(get(messages(id)).cookie(cookie(LEADER))).andExpect(status().isOk())
                .andExpect(jsonPath("$.messages[0].authorProfileId").value(org.hamcrest.Matchers.matchesPattern(com.coms.backend.domain.ProfileIds.PATTERN))).andExpect(jsonPath("$.messages[0].authorGeneration").value("60"));
        mvc.perform(get("/api/study-groups/{id}/members", id).cookie(cookie(MEMBER))).andExpect(status().isOk())
                // a member who does not manage the group no longer gets another member's student id: find the leader by role
                .andExpect(jsonPath("$[?(@.role=='LEADER')].generation").value("58"))
                .andExpect(jsonPath("$[?(@.studentId=='" + LEADER + "')]").isEmpty())
                .andExpect(jsonPath("$[?(@.studentId=='" + MEMBER + "')].generation").value("60"));
        mvc.perform(get("/api/study-groups/{id}", id).cookie(cookie(MEMBER))).andExpect(status().isOk())
                .andExpect(jsonPath("$.leaderGeneration").value("58"));

        // a deleted message stays a bare tombstone: no author, so no generation either
        mvc.perform(delete("/api/study-groups/{id}/messages/{mid}", id, said).cookie(cookie(MEMBER)).header("Origin", ORIGIN))
                .andExpect(status().isNoContent());
        mvc.perform(get(messages(id)).cookie(cookie(LEADER))).andExpect(status().isOk())
                .andExpect(jsonPath("$.messages[0].deleted").value(true)).andExpect(jsonPath("$.messages[0].authorGeneration").doesNotExist())
                .andExpect(jsonPath("$.messages[0].authorProfileId").doesNotExist());
    }

    @Test void chatPagesBySeqKeepsNewlinesAndTracksUnread() throws Exception {
        long id = create("STUDY");
        join(id, MEMBER, true);
        for (int i = 1; i <= 55; i++) seed(id, LEADER, "m" + i);
        seed(id, LEADER, "<b>줄1</b>\n줄2");
        mvc.perform(get("/api/study-groups/{id}", id).cookie(cookie(MEMBER))).andExpect(jsonPath("$.unreadCount").value(56));
        mvc.perform(get("/api/study-groups").cookie(cookie(MEMBER))).andExpect(jsonPath("$[0].unreadCount").value(56));
        JsonNode first = body(mvc.perform(get(messages(id)).cookie(cookie(MEMBER))).andExpect(status().isOk()));
        JsonNode latest = first.get("messages");
        assertThat(latest).hasSize(50);
        assertThat(first.get("hasMore").asBoolean()).isTrue();
        assertThat(latest.get(49).get("body").asText()).isEqualTo("<b>줄1</b>\n줄2");
        assertThat(latest.get(0).get("body").asText()).isEqualTo("m7");
        mvc.perform(get("/api/study-groups/{id}", id).cookie(cookie(MEMBER))).andExpect(jsonPath("$.unreadCount").value(0));
        long oldest = latest.get(0).get("id").asLong();
        JsonNode older = body(mvc.perform(get(messages(id)).param("before", String.valueOf(oldest)).cookie(cookie(MEMBER))));
        assertThat(older.get("messages")).hasSize(6);
        assertThat(older.get("hasMore").asBoolean()).isFalse();
        assertThat(older.get("messages").get(0).get("body").asText()).isEqualTo("m1");
        seed(id, LEADER, "new");
        JsonNode poll = body(mvc.perform(get(messages(id)).param("since", first.get("cursor").asText()).cookie(cookie(MEMBER))));
        assertThat(poll.get("messages")).hasSize(1);
        assertThat(poll.get("messages").get(0).get("body").asText()).isEqualTo("new");
        String cursor = poll.get("cursor").asText();
        JsonNode empty = body(mvc.perform(get(messages(id)).param("since", cursor).cookie(cookie(MEMBER))));
        assertThat(empty.get("messages")).isEmpty();
        assertThat(empty.get("cursor").asText()).isEqualTo(cursor);
    }

    @Test void postingNeverMovesTheReadPositionPastUndeliveredMessages() throws Exception {
        long id = create("CLUB");
        join(id, MEMBER, true);
        seed(id, LEADER, "a");
        seed(id, LEADER, "b");
        say(id, MEMBER, "내 글").andExpect(status().isCreated());
        assertThat(rooms.unreadCounts(members.findByStudentId(MEMBER).orElseThrow(), java.util.List.of(id)).get(id)).isEqualTo(2L);
        mvc.perform(get(messages(id)).cookie(cookie(MEMBER))).andExpect(status().isOk());
        assertThat(rooms.unreadCounts(members.findByStudentId(MEMBER).orElseThrow(), java.util.List.of(id))).isEmpty();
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
        assertThat(messageRows.findById(mine).orElseThrow().getAuthorMemberId()).isNull();
        mvc.perform(get(messages(id)).cookie(cookie(OUTSIDER))).andExpect(jsonPath("$.messages[0].deleted").value(true))
                .andExpect(jsonPath("$.messages[0].body").doesNotExist()).andExpect(jsonPath("$.messages[0].authorName").doesNotExist())
                .andExpect(jsonPath("$.messages[1].deleted").value(true));
        mvc.perform(post("/api/study-groups/{id}/end", id).cookie(cookie(OFFICER)).header("Origin", ORIGIN)).andExpect(status().isOk());
        say(id, MEMBER, "late").andExpect(status().isConflict());
        mvc.perform(get(messages(id)).cookie(cookie(MEMBER))).andExpect(status().isOk());
    }

    @Test void rateLimitCapsPostsPerMemberAndRejectsBadBodies() throws Exception {
        long id = create("CLUB");
        join(id, SPAMMER, true);
        join(id, OUTSIDER, true);
        say(id, SPAMMER, "  ").andExpect(status().isBadRequest());
        say(id, SPAMMER, "\u200B\u200D \uFEFF").andExpect(status().isBadRequest());
        say(id, SPAMMER, "\u200E").andExpect(status().isBadRequest());
        say(id, SPAMMER, " \u200E\u00A0\u202A ").andExpect(status().isBadRequest());
        say(id, SPAMMER, "x".repeat(1001)).andExpect(status().isBadRequest());
        for (int i = 0; i < 20; i++) say(id, SPAMMER, "s" + i).andExpect(status().isCreated());
        say(id, SPAMMER, "too many").andExpect(status().isTooManyRequests());
        say(id, OUTSIDER, "others unaffected").andExpect(status().isCreated());
    }

    @Test void noticesAreLeaderWritableMemberReadablePagedAndLinkToTheRoom() throws Exception {
        long club = create("CLUB");
        long study = create("STUDY");
        join(club, MEMBER, true);
        join(club, PENDING, false);
        join(study, MEMBER, true);
        notice(club, MEMBER, NOTE).andExpect(status().isForbidden());
        long noticeId = body(notice(club, LEADER, NOTE).andExpect(status().isCreated())).get("id").asLong();
        notice(study, LEADER, NOTE).andExpect(status().isCreated());
        notice(club, LEADER, "{\"title\":\"일반\",\"body\":\"내용\",\"pinned\":false}").andExpect(status().isCreated());
        assertThat(notifications.findTop30ByRecipientStudentIdOrderByCreatedAtDesc(MEMBER))
                .anyMatch(n -> ("/groups/" + club + "?notice=" + noticeId).equals(n.getAcceptUrl()))
                .anyMatch(n -> n.getAcceptUrl() != null && n.getAcceptUrl().startsWith("/study/groups/" + study + "?notice="));
        assertThat(notifications.findTop30ByRecipientStudentIdOrderByCreatedAtDesc(PENDING).stream().filter(n -> n.getAcceptUrl() != null && n.getAcceptUrl().contains("?notice="))).isEmpty();
        assertThat(notifications.findTop30ByRecipientStudentIdOrderByCreatedAtDesc(LEADER).stream().filter(n -> n.getAcceptUrl() != null && n.getAcceptUrl().contains("?notice="))).isEmpty();
        mvc.perform(get("/api/study-groups/{id}/notices", club).cookie(cookie(MEMBER))).andExpect(status().isOk())
                .andExpect(jsonPath("$.pinned.length()").value(1)).andExpect(jsonPath("$.pinned[0].id").value(noticeId))
                .andExpect(jsonPath("$.notices.length()").value(1)).andExpect(jsonPath("$.hasMore").value(false));
        mvc.perform(put("/api/study-groups/{id}/notices/{n}", club, noticeId).cookie(cookie(LEADER)).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content("{\"title\":\"수정\",\"body\":\"본문\",\"pinned\":false}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.title").value("수정"));
        mvc.perform(delete("/api/study-groups/{id}/notices/{n}", club, noticeId).cookie(cookie(MEMBER)).header("Origin", ORIGIN)).andExpect(status().isForbidden());
        mvc.perform(delete("/api/study-groups/{id}/notices/{n}", club, noticeId).cookie(cookie(LEADER)).header("Origin", ORIGIN)).andExpect(status().isNoContent());
        // the copies in other inboxes go with the notice
        assertThat(notifications.findTop30ByRecipientStudentIdOrderByCreatedAtDesc(MEMBER))
                .noneMatch(n -> ("/groups/" + club + "?notice=" + noticeId).equals(n.getAcceptUrl()));
    }

    @Test void pinnedNoticesAreCappedAtTwentyOnCreateAndEdit() throws Exception {
        long id = create("CLUB");
        long leader = members.findByStudentId(LEADER).orElseThrow().getId();
        for (int i = 0; i < 20; i++) {
            com.coms.backend.domain.GroupNotice n = new com.coms.backend.domain.GroupNotice();
            n.setGroupId(id); n.setAuthorMemberId(leader); n.setTitle("p" + i); n.setBody("b"); n.setPinned(true);
            n.setCreatedAt(java.time.LocalDateTime.now());
            notices.save(n);
        }
        notice(id, LEADER, NOTE).andExpect(status().isConflict());
        long loose = body(notice(id, LEADER, "{\"title\":\"일반\",\"body\":\"내용\",\"pinned\":false}").andExpect(status().isCreated())).get("id").asLong();
        mvc.perform(put("/api/study-groups/{id}/notices/{n}", id, loose).cookie(cookie(LEADER)).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content("{\"title\":\"일반\",\"body\":\"내용\",\"pinned\":true}")).andExpect(status().isConflict());
        long pinnedId = notices.findAll().stream().filter(n -> n.isPinned() && n.getGroupId().equals(id)).findFirst().orElseThrow().getId();
        mvc.perform(put("/api/study-groups/{id}/notices/{n}", id, pinnedId).cookie(cookie(LEADER)).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content("{\"title\":\"고친 제목\",\"body\":\"내용\",\"pinned\":true}")).andExpect(status().isOk());
        assertThat(notices.countByGroupIdAndPinnedTrue(id)).isEqualTo(20);
    }

    @Test void badNoticeInputDoesNotSpendThePostingAllowance() throws Exception {
        long id = create("CLUB");
        for (int i = 0; i < 6; i++) notice(id, LEADER, "{\"title\":\"  \",\"body\":\"b\",\"pinned\":false}").andExpect(status().isBadRequest());
        notice(id, LEADER, "{\"title\":\"ok\",\"body\":\"   \",\"pinned\":false}").andExpect(status().isBadRequest());
        for (int i = 0; i < 5; i++) notice(id, LEADER, "{\"title\":\"n" + i + "\",\"body\":\"b\",\"pinned\":false}").andExpect(status().isCreated());
    }

    @Test void noticeListPagesAndCreationIsRateLimited() throws Exception {
        long id = create("CLUB");
        join(id, MEMBER, true);
        for (int i = 1; i <= 5; i++) notice(id, LEADER, "{\"title\":\"n" + i + "\",\"body\":\"b\",\"pinned\":false}").andExpect(status().isCreated());
        notice(id, LEADER, NOTE).andExpect(status().isTooManyRequests());
        JsonNode firstPage = body(mvc.perform(get("/api/study-groups/{id}/notices", id).param("limit", "2").cookie(cookie(MEMBER))));
        assertThat(firstPage.get("notices")).hasSize(2);
        assertThat(firstPage.get("hasMore").asBoolean()).isTrue();
        assertThat(firstPage.get("notices").get(0).get("title").asText()).isEqualTo("n5");
        long last = firstPage.get("notices").get(1).get("id").asLong();
        JsonNode next = body(mvc.perform(get("/api/study-groups/{id}/notices", id).param("limit", "2").param("before", String.valueOf(last)).cookie(cookie(MEMBER))));
        assertThat(next.get("notices").get(0).get("title").asText()).isEqualTo("n3");
        assertThat(next.get("pinned")).isEmpty();
    }

    @Test void memberPurgeLeavesTombstonesAndReadMarksDoNotPassToAReusedStudentId() throws Exception {
        long id = create("CLUB");
        join(id, MEMBER, true);
        join(id, OUTSIDER, true);
        seed(id, LEADER, "리더 글");
        long mine = messageId(say(id, MEMBER, "내 글"));
        notice(id, LEADER, NOTE).andExpect(status().isCreated());
        JsonNode before = body(mvc.perform(get(messages(id)).cookie(cookie(OUTSIDER))));
        String cursor = before.get("cursor").asText();
        assertThat(notifications.findTop30ByRecipientStudentIdOrderByCreatedAtDesc(MEMBER)).isNotEmpty();
        studies.deleteDataForMember(MEMBER);
        studies.deleteDataForMember(LEADER);
        assertThat(reads.findAll().stream().filter(r -> r.getGroupId() == id && r.getMemberId().equals(memberId(MEMBER)))).isEmpty();
        assertThat(notices.findAll().stream().filter(n -> n.getGroupId() == id)).isEmpty();
        assertThat(notifications.findTop30ByRecipientStudentIdOrderByCreatedAtDesc(OUTSIDER).stream().filter(n -> n.getAcceptUrl() != null && n.getAcceptUrl().contains("?notice="))).isEmpty();
        var rows = messageRows.findAll().stream().filter(m -> m.getGroupId() == id).toList();
        assertThat(rows).hasSize(2).allMatch(m -> m.getBody().isEmpty() && m.getDeletedAt() != null && m.getAuthorMemberId() == null);
        // other members' open rooms receive the tombstones through the normal poll
        JsonNode poll = body(mvc.perform(get(messages(id)).param("since", cursor).cookie(cookie(OUTSIDER))));
        assertThat(poll.get("messages")).hasSize(2); // the leader's message was purged too
        for (JsonNode message : poll.get("messages")) assertThat(message.get("deleted").asBoolean()).isTrue();
        assertThat(poll.get("messages").findValuesAsText("id")).contains(String.valueOf(mine));
        // same student id signs up again: a message at or below the old read position is still unread
        members.delete(members.findByStudentId(MEMBER).orElseThrow());
        members.flush();
        save(MEMBER, Member.Role.USER);
        seed(id, OUTSIDER, "옛 글");
        assertThat(rooms.unreadCounts(members.findByStudentId(MEMBER).orElseThrow(), java.util.List.of(id)).get(id)).isEqualTo(1L);
    }

    @Test void pollDeliversDeletionAsATombstoneInCommitOrder() throws Exception {
        long id = create("CLUB");
        join(id, MEMBER, true);
        long first = messageId(say(id, MEMBER, "지울 글"));
        say(id, MEMBER, "남길 글").andExpect(status().isCreated());
        String cursor = body(mvc.perform(get(messages(id)).cookie(cookie(LEADER)))).get("cursor").asText();
        assertThat(body(mvc.perform(get(messages(id)).param("since", cursor).cookie(cookie(LEADER)))).get("messages")).isEmpty();
        mvc.perform(delete(messages(id) + "/{m}", first).cookie(cookie(LEADER)).header("Origin", ORIGIN)).andExpect(status().isNoContent());
        mvc.perform(get(messages(id)).param("since", cursor).cookie(cookie(LEADER)))
                .andExpect(jsonPath("$.messages.length()").value(1)).andExpect(jsonPath("$.messages[0].id").value(first))
                .andExpect(jsonPath("$.messages[0].deleted").value(true)).andExpect(jsonPath("$.messages[0].body").doesNotExist());
    }

    @Test void clubGroupsHaveAttendanceButNoMaterialsInterestOrCourseApis() throws Exception {
        long club = create("CLUB");
        long study = create("STUDY");
        join(club, MEMBER, true);
        join(study, MEMBER, true);
        // 명세 변경: attendance (rounds, rates) is shared by CLUB and STUDY groups.
        for (String path : new String[]{"/sessions", "/attendance/rates"}) {
            mvc.perform(get("/api/study-groups/{id}" + path, club).cookie(cookie(LEADER))).andExpect(status().isOk());
        }
        String[] paths = {"/interest", "/course-progress?courseId=web"};
        for (String path : paths) {
            String url = "/api/study-groups/{id}" + path;
            mvc.perform(get(url, club).cookie(cookie(LEADER))).andExpect(status().isNotFound());
            mvc.perform(get(url, club).cookie(cookie(OFFICER))).andExpect(status().isNotFound());
            mvc.perform(get(url, study).cookie(cookie(LEADER))).andExpect(status().isOk());
        }
        mvc.perform(put("/api/study-groups/{id}/interest", club).cookie(cookie(MEMBER)).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content("{\"slots\":[]}")).andExpect(status().isNotFound());
        mvc.perform(get("/api/files").param("studyGroupId", String.valueOf(club)).cookie(cookie(MEMBER))).andExpect(status().isNotFound());
    }

    private void seed(long id, String author, String text) {
        var row = new com.coms.backend.domain.GroupMessage();
        row.setGroupId(id);
        row.setAuthorMemberId(memberId(author));
        row.setBody(text);
        groups.bumpRoomSeq(id);
        row.setChangedSeq(groups.roomSeq(id));
        row.setCreatedAt(java.time.LocalDateTime.now());
        messageRows.saveAndFlush(row);
    }

    private Long memberId(String studentId) { return members.findByStudentId(studentId).orElseThrow().getId(); }

    private ResultActions notice(long id, String as, String content) throws Exception {
        return mvc.perform(post("/api/study-groups/{id}/notices", id).cookie(cookie(as)).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content(content));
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
