package com.coms.backend.controller;

import com.coms.backend.domain.Member;
import com.coms.backend.domain.MemberPermissionOverride;
import com.coms.backend.domain.Notification;
import com.coms.backend.domain.Permission;
import com.coms.backend.domain.StudyGroup;
import com.coms.backend.domain.StudyGroupMember;
import com.coms.backend.domain.StudySession;
import com.coms.backend.repository.MemberRepository;
import com.coms.backend.repository.MemberPermissionOverrideRepository;
import com.coms.backend.repository.NotificationRepository;
import com.coms.backend.repository.StudyGroupRepository;
import com.coms.backend.repository.StudyGroupMemberRepository;
import com.coms.backend.repository.StudySessionRepository;
import com.coms.backend.security.JwtTokenProvider;
import com.coms.backend.service.StudyGroupService;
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
import org.springframework.transaction.annotation.Transactional;

import java.nio.charset.StandardCharsets;
import java.time.LocalDateTime;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.nullValue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest(properties = {
        "jwt.secret=test-secret-key-with-at-least-32-chars",
        "cors.allowed-origins=https://coms.kw.ac.kr",
        "spring.datasource.url=jdbc:h2:mem:study-groups-test;MODE=PostgreSQL;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1",
        "storage.location=./build/test-uploads/study-groups"
})
@AutoConfigureMockMvc
@Transactional
class StudyGroupIntegrationTest {
    private static final String ORIGIN = "https://coms.kw.ac.kr";
    private static final String LEADER = "2026112401";
    private static final String MEMBER = "2026112402";
    private static final String ASSOCIATE = "2026112403";
    private static final String MANAGER = "2026112404";
    @Autowired MockMvc mvc;
    @Autowired JwtTokenProvider tokens;
    @Autowired MemberRepository members;
    @Autowired MemberPermissionOverrideRepository overrides;
    @Autowired NotificationRepository notifications;
    @Autowired StudyGroupRepository groups;
    @Autowired StudyGroupMemberRepository memberships;
    @Autowired StudySessionRepository rounds;
    @Autowired StudyGroupService studies;
    private final ObjectMapper json = new ObjectMapper();

    @BeforeEach void setUp() {
        save(LEADER, Member.Role.USER);
        save(MEMBER, Member.Role.USER);
        save(ASSOCIATE, Member.Role.ASSOCIATE);
        save(MANAGER, Member.Role.ADMIN);
    }

    @Test void proposalAndGuestVisibilityFollowRoles() throws Exception {
        mvc.perform(post("/api/study-groups").header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON).content(write()))
                .andExpect(status().isUnauthorized());
        mvc.perform(post("/api/study-groups").cookie(cookie(ASSOCIATE)).header("Origin", ORIGIN)
                        .contentType(MediaType.APPLICATION_JSON).content(write())).andExpect(status().isForbidden());
        long id = propose();
        mvc.perform(get("/api/study-groups")).andExpect(status().isOk()).andExpect(jsonPath("$").isEmpty());
        mvc.perform(get("/api/study-groups/{id}", id)).andExpect(status().isUnauthorized());
        mvc.perform(post("/api/study-groups/{id}/approve", id).cookie(cookie(LEADER)).header("Origin", ORIGIN))
                .andExpect(status().isForbidden());
        mvc.perform(post("/api/study-groups/{id}/approve", id).cookie(cookie(MANAGER)).header("Origin", ORIGIN))
                .andExpect(status().isOk()).andExpect(jsonPath("$.status").value("RECRUITING"));
        mvc.perform(get("/api/study-groups")).andExpect(status().isOk())
                .andExpect(jsonPath("$[0].name").value("자바 스터디"))
                .andExpect(jsonPath("$[0].leaderName").value(LEADER))
                .andExpect(jsonPath("$[0].leaderStudentId").doesNotExist())
                // a guest gets the leader's name only, no profile id or 기수
                .andExpect(jsonPath("$[0].leaderProfileId").doesNotExist())
                .andExpect(jsonPath("$[0].leaderGeneration").doesNotExist())
                .andExpect(jsonPath("$[0].interestCount").doesNotExist())
                .andExpect(jsonPath("$[0].createdBy").doesNotExist());
        mvc.perform(get("/api/study-groups").cookie(cookie(MANAGER))).andExpect(status().isOk())
                .andExpect(jsonPath("$[0].leaderProfileId").value(org.hamcrest.Matchers.matchesPattern(com.coms.backend.domain.ProfileIds.PATTERN)));
    }

    @Test void interestIsIdempotentAndNamesAreManagerOnly() throws Exception {
        long id = propose();
        String answer = "{\"slots\":[\"TUE_EVENING\",\"TUE_EVENING\",\"FRI_MORNING\"],\"level\":\"BEGINNER\"}";
        for (int i = 0; i < 2; i++) mvc.perform(put("/api/study-groups/{id}/interest", id)
                .cookie(cookie(ASSOCIATE)).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content(answer)).andExpect(status().isOk());
        mvc.perform(get("/api/study-groups/{id}/interest", id).cookie(cookie(MEMBER)))
                .andExpect(status().isOk()).andExpect(jsonPath("$.total").value(1))
                .andExpect(jsonPath("$.slots.TUE_EVENING").value(1))
                .andExpect(jsonPath("$.levels.BEGINNER").value(1))
                .andExpect(jsonPath("$.names").value(nullValue()));
        mvc.perform(get("/api/study-groups/{id}/interest", id).cookie(cookie(LEADER)))
                .andExpect(status().isOk()).andExpect(jsonPath("$.names[0].profileId").value(org.hamcrest.Matchers.matchesPattern(com.coms.backend.domain.ProfileIds.PATTERN))).andExpect(jsonPath("$.names[0].studentId").doesNotExist());
        mvc.perform(put("/api/study-groups/{id}/interest", id).cookie(cookie(MEMBER)).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content("{\"slots\":[\"BAD\"]}"))
                .andExpect(status().isBadRequest());
    }

    @Test void staleGroupEditCannotOverwriteTheLatestName() throws Exception {
        long id = propose();
        String path = "/api/study-groups/" + id;
        var initial = json.readTree(mvc.perform(get(path).cookie(cookie(LEADER)))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsByteArray());
        long version = initial.path("version").asLong();
        var first = (com.fasterxml.jackson.databind.node.ObjectNode) json.readTree(write());
        first.put("version", version).put("name", "새 스터디 이름");
        mvc.perform(put(path).cookie(cookie(MANAGER)).header("Origin", ORIGIN)
                        .contentType(MediaType.APPLICATION_JSON).content(first.toString()))
                .andExpect(status().isOk());
        var stale = (com.fasterxml.jackson.databind.node.ObjectNode) json.readTree(write());
        stale.put("version", version).put("description", "오래된 초안의 새 소개");
        mvc.perform(put(path).cookie(cookie(LEADER)).header("Origin", ORIGIN)
                        .contentType(MediaType.APPLICATION_JSON).content(stale.toString()))
                .andExpect(status().isConflict()).andExpect(jsonPath("$.message").value(org.hamcrest.Matchers.containsString("새로고침")));
        mvc.perform(get(path).cookie(cookie(LEADER))).andExpect(status().isOk())
                .andExpect(jsonPath("$.name").value("새 스터디 이름"))
                .andExpect(jsonPath("$.description").value("함께 공부해요"))
                .andExpect(jsonPath("$.version").value(org.hamcrest.Matchers.greaterThan((int) version)));
    }

    @Test void staleRoundEditCannotOverwriteTheLatestTopicAndDate() throws Exception {
        long id = propose();
        mvc.perform(post("/api/study-groups/{id}/approve", id).cookie(cookie(MANAGER)).header("Origin", ORIGIN))
                .andExpect(status().isOk());
        String rounds = "/api/study-groups/" + id + "/sessions";
        var draft = json.createObjectNode().put("date", "2025-09-01").put("topic", "이전 주제").put("notes", "이전 메모");
        var initial = json.readTree(mvc.perform(post(rounds).cookie(cookie(LEADER)).header("Origin", ORIGIN)
                        .contentType(MediaType.APPLICATION_JSON).content(draft.toString()))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsByteArray());
        long version = initial.path("version").asLong();
        String path = rounds + "/" + initial.get("id").asLong();
        var first = draft.deepCopy().put("version", version).put("date", "2025-09-02").put("topic", "새 주제");
        mvc.perform(put(path).cookie(cookie(MANAGER)).header("Origin", ORIGIN)
                        .contentType(MediaType.APPLICATION_JSON).content(first.toString()))
                .andExpect(status().isOk());
        draft.put("version", version).put("notes", "오래된 초안의 새 메모");
        mvc.perform(put(path).cookie(cookie(LEADER)).header("Origin", ORIGIN)
                        .contentType(MediaType.APPLICATION_JSON).content(draft.toString()))
                .andExpect(status().isConflict()).andExpect(jsonPath("$.message").value(org.hamcrest.Matchers.containsString("새로고침")));
        mvc.perform(get(path).cookie(cookie(LEADER))).andExpect(status().isOk())
                .andExpect(jsonPath("$.topic").value("새 주제"))
                .andExpect(jsonPath("$.date").value("2025-09-02"))
                .andExpect(jsonPath("$.notes").value("이전 메모"))
                .andExpect(jsonPath("$.version").value(org.hamcrest.Matchers.greaterThan((int) version)));
    }

    @Test void guestInterestSortDoesNotRevealDemandOrder() throws Exception {
        long popular = propose();
        mvc.perform(put("/api/study-groups/{id}/interest", popular).cookie(cookie(ASSOCIATE)).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content("{\"slots\":[]}"))
                .andExpect(status().isOk());
        mvc.perform(post("/api/study-groups/{id}/approve", popular).cookie(cookie(MANAGER)).header("Origin", ORIGIN))
                .andExpect(status().isOk());
        mvc.perform(post("/api/study-groups?direct=true").cookie(cookie(MANAGER)).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content(write().replace("자바 스터디", "최신 스터디")))
                .andExpect(status().isCreated());
        mvc.perform(get("/api/study-groups?sort=interest"))
                .andExpect(status().isOk()).andExpect(jsonPath("$[0].name").value("최신 스터디"))
                .andExpect(jsonPath("$[0].interestCount").doesNotExist());
        mvc.perform(get("/api/study-groups?sort=interest").cookie(cookie(MEMBER)))
                .andExpect(status().isOk()).andExpect(jsonPath("$[0].name").value("자바 스터디"))
                .andExpect(jsonPath("$[0].interestCount").value(1));
    }

    @Test void capacityAndApprovalProtectMembership() throws Exception {
        long id = propose();
        String otherApplicant = "2026112406";
        save(otherApplicant, Member.Role.USER);
        mvc.perform(post("/api/study-groups/{id}/approve", id).cookie(cookie(MANAGER)).header("Origin", ORIGIN))
                .andExpect(status().isOk());
        mvc.perform(post("/api/study-groups/{id}/join", id).cookie(cookie(otherApplicant)).header("Origin", ORIGIN))
                .andExpect(status().isOk()).andExpect(jsonPath("$.status").value("PENDING"));
        mvc.perform(post("/api/study-groups/{id}/join", id).cookie(cookie(MEMBER)).header("Origin", ORIGIN))
                .andExpect(status().isOk()).andExpect(jsonPath("$.status").value("PENDING"));
        assertThat(notifications.findTop30ByRecipientStudentIdOrderByCreatedAtDesc(LEADER))
                .anyMatch(n -> n.getType() == Notification.Type.STUDY_ACTIVITY && MEMBER.equals(n.getActorStudentId()));
        mvc.perform(get("/api/study-groups/{id}/members", id).cookie(cookie(MEMBER)))
                .andExpect(status().isForbidden());
        mvc.perform(get("/api/study-groups/{id}/members", id).cookie(cookie(LEADER)))
                .andExpect(status().isOk()).andExpect(jsonPath("$[1].status").value("PENDING"));
        mvc.perform(put("/api/study-groups/{id}/members/{studentId}", id, MEMBER)
                        .cookie(cookie(LEADER)).header("Origin", ORIGIN)
                        .contentType(MediaType.APPLICATION_JSON).content("{}"))
                .andExpect(status().isBadRequest());
        mvc.perform(put("/api/study-groups/{id}/members/{studentId}", id, MEMBER)
                        .cookie(cookie(LEADER)).header("Origin", ORIGIN)
                        .contentType(MediaType.APPLICATION_JSON).content("{\"approved\":true}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.status").value("APPROVED"));
        assertThat(notifications.findTop30ByRecipientStudentIdOrderByCreatedAtDesc(MEMBER))
                .anyMatch(n -> n.getType() == Notification.Type.STUDY_ACTIVITY && LEADER.equals(n.getActorStudentId()));
        mvc.perform(get("/api/study-groups/{id}/members", id).cookie(cookie(MEMBER)))
                .andExpect(status().isOk()).andExpect(jsonPath("$").isArray());
        mvc.perform(post("/api/study-groups/{id}/join", id).cookie(cookie(MEMBER)).header("Origin", ORIGIN))
                .andExpect(status().isConflict());
        String extra = "2026112405";
        save(extra, Member.Role.USER);
        mvc.perform(post("/api/study-groups/{id}/join", id).cookie(cookie(extra)).header("Origin", ORIGIN))
                .andExpect(status().isOk());
        mvc.perform(put("/api/study-groups/{id}/members/{studentId}", id, extra)
                        .cookie(cookie(LEADER)).header("Origin", ORIGIN)
                        .contentType(MediaType.APPLICATION_JSON).content("{\"approved\":true}"))
                .andExpect(status().isConflict());
        assertThat(groups.findById(id).orElseThrow().getStatus()).isEqualTo(StudyGroup.Status.RECRUITING);
    }

    @Test void associateWithActivityPermissionCanCreateOnlyWithAnEligibleLeader() throws Exception {
        overrides.saveAndFlush(new MemberPermissionOverride(ASSOCIATE, Permission.ACTIVITY_WRITE,
                MemberPermissionOverride.Effect.GRANT, MANAGER));
        String delegated = write().replace("\"capacity\":2", "\"capacity\":2,\"leaderStudentId\":\"" + LEADER + "\"");

        mvc.perform(post("/api/study-groups").param("direct", "true").cookie(cookie(MEMBER)).header("Origin", ORIGIN)
                        .contentType(MediaType.APPLICATION_JSON).content(delegated)).andExpect(status().isForbidden());
        mvc.perform(post("/api/study-groups").cookie(cookie(ASSOCIATE)).header("Origin", ORIGIN)
                        .contentType(MediaType.APPLICATION_JSON).content(delegated)).andExpect(status().isForbidden());
        mvc.perform(post("/api/study-groups").param("direct", "true").cookie(cookie(ASSOCIATE)).header("Origin", ORIGIN)
                        .contentType(MediaType.APPLICATION_JSON).content(write())).andExpect(status().isForbidden());
        mvc.perform(post("/api/study-groups").param("direct", "true").cookie(cookie(ASSOCIATE)).header("Origin", ORIGIN)
                        .contentType(MediaType.APPLICATION_JSON).content(delegated)).andExpect(status().isCreated())
                .andExpect(jsonPath("$.status").value("RECRUITING"))
                .andExpect(jsonPath("$.leaderStudentId").value(LEADER))
                .andExpect(jsonPath("$.createdBy").value(ASSOCIATE));
    }

    @Test void managementAndMembershipActionsKeepTheirSeparateGuards() throws Exception {
        long id = propose();
        mvc.perform(put("/api/study-groups/{id}", id).cookie(cookie(MEMBER)).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content(write())).andExpect(status().isForbidden());
        mvc.perform(put("/api/study-groups/{id}", id).cookie(cookie(LEADER)).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content(write().replace("}", ",\"version\":0}")))
                .andExpect(status().isOk());
        mvc.perform(post("/api/study-groups/{id}/approve", id).cookie(cookie(MANAGER)).header("Origin", ORIGIN))
                .andExpect(status().isOk());
        mvc.perform(post("/api/study-groups/{id}/start", id).cookie(cookie(MEMBER)).header("Origin", ORIGIN))
                .andExpect(status().isForbidden());
        mvc.perform(post("/api/study-groups/{id}/start", id).cookie(cookie(LEADER)).header("Origin", ORIGIN))
                .andExpect(status().isOk()).andExpect(jsonPath("$.status").value("ACTIVE"));
        mvc.perform(post("/api/study-groups/{id}/join", id).cookie(cookie(MEMBER)).header("Origin", ORIGIN))
                .andExpect(status().isOk());
        mvc.perform(delete("/api/study-groups/{id}/members/{studentId}", id, MEMBER)
                .cookie(cookie(ASSOCIATE)).header("Origin", ORIGIN)).andExpect(status().isForbidden());
        mvc.perform(put("/api/study-groups/{id}/members/{studentId}", id, MEMBER).cookie(cookie(LEADER)).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content("{\"approved\":false}")).andExpect(status().isNoContent());
        mvc.perform(post("/api/study-groups/{id}/join", id).cookie(cookie(MEMBER)).header("Origin", ORIGIN))
                .andExpect(status().isOk());
        mvc.perform(delete("/api/study-groups/{id}/members/me", id).cookie(cookie(MEMBER)).header("Origin", ORIGIN))
                .andExpect(status().isNoContent());
        mvc.perform(delete("/api/study-groups/{id}/members/me", id).cookie(cookie(LEADER)).header("Origin", ORIGIN))
                .andExpect(status().isConflict());
        mvc.perform(post("/api/study-groups/{id}/end", id).cookie(cookie(MEMBER)).header("Origin", ORIGIN))
                .andExpect(status().isForbidden());
        mvc.perform(post("/api/study-groups/{id}/end", id).cookie(cookie(MANAGER)).header("Origin", ORIGIN))
                .andExpect(status().isOk()).andExpect(jsonPath("$.status").value("ENDED"));
    }

    @Test void associatesCanViewAndExpressInterestButOnlyFullMembersCanApply() throws Exception {
        long id = propose();
        mvc.perform(post("/api/study-groups/{id}/approve", id).cookie(cookie(MANAGER)).header("Origin", ORIGIN))
                .andExpect(status().isOk());
        mvc.perform(get("/api/study-groups/{id}", id).cookie(cookie(ASSOCIATE))).andExpect(status().isOk());
        mvc.perform(put("/api/study-groups/{id}/interest", id).cookie(cookie(ASSOCIATE)).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content("{\"slots\":[\"MON_MORNING\"]}"))
                .andExpect(status().isOk());
        mvc.perform(post("/api/study-groups/{id}/join", id).cookie(cookie(ASSOCIATE)).header("Origin", ORIGIN))
                .andExpect(status().isForbidden());
        assertThat(memberships.findByGroupIdAndStudentId(id, ASSOCIATE)).isEmpty();
        mvc.perform(post("/api/study-groups/{id}/join", id).cookie(cookie(MEMBER)).header("Origin", ORIGIN))
                .andExpect(status().isOk()).andExpect(jsonPath("$.status").value("PENDING"));
    }

    @Test void pendingApplicantCannotBeApprovedAfterDemotionAndApprovedMemberLosesRosterAccess() throws Exception {
        long id = propose();
        mvc.perform(post("/api/study-groups/{id}/approve", id).cookie(cookie(MANAGER)).header("Origin", ORIGIN))
                .andExpect(status().isOk());
        mvc.perform(post("/api/study-groups/{id}/join", id).cookie(cookie(MEMBER)).header("Origin", ORIGIN))
                .andExpect(status().isOk());
        Member account = members.findByStudentId(MEMBER).orElseThrow();
        account.setRole(Member.Role.ASSOCIATE);
        members.saveAndFlush(account);
        mvc.perform(put("/api/study-groups/{id}/members/{studentId}", id, MEMBER).cookie(cookie(LEADER))
                        .header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"approved\":true}"))
                .andExpect(status().isForbidden());
        assertThat(memberships.findByGroupIdAndStudentId(id, MEMBER).orElseThrow().getStatus())
                .isEqualTo(StudyGroupMember.Status.PENDING);
        account.setRole(Member.Role.USER);
        members.saveAndFlush(account);
        mvc.perform(put("/api/study-groups/{id}/members/{studentId}", id, MEMBER).cookie(cookie(LEADER))
                        .header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"approved\":true}"))
                .andExpect(status().isOk());
        account.setRole(Member.Role.ASSOCIATE);
        members.saveAndFlush(account);
        mvc.perform(get("/api/study-groups/{id}/members", id).cookie(cookie(MEMBER)))
                .andExpect(status().isForbidden());
        overrides.saveAndFlush(new MemberPermissionOverride(MEMBER, Permission.ACTIVITY_WRITE,
                MemberPermissionOverride.Effect.GRANT, MANAGER));
        mvc.perform(get("/api/study-groups/{id}/members", id).cookie(cookie(MEMBER)))
                .andExpect(status().isForbidden());
        assertThat(memberships.findByGroupIdAndStudentId(id, MEMBER).orElseThrow().getStatus())
                .isEqualTo(StudyGroupMember.Status.APPROVED);
    }

    @Test void everyoneWhoMayApproveHearsOfAProposal() throws Exception {
        save("2026112420", Member.Role.OFFICER);
        overrides.saveAndFlush(new MemberPermissionOverride("2026112420", Permission.ACTIVITY_WRITE,
                MemberPermissionOverride.Effect.GRANT, MANAGER));
        propose();
        for (String approver : new String[] {MANAGER, "2026112420"})
            assertThat(notifications.findTop30ByRecipientStudentIdOrderByCreatedAtDesc(approver)).hasSize(1);
        assertThat(notifications.findTop30ByRecipientStudentIdOrderByCreatedAtDesc(MEMBER)).isEmpty();
    }

    @Test void onlyTheRemovedMemberIsToldTheyCannotApply() throws Exception {
        long id = propose();
        mvc.perform(post("/api/study-groups/{id}/approve", id).cookie(cookie(MANAGER)).header("Origin", ORIGIN))
                .andExpect(status().isOk());
        StudyGroupMember row = new StudyGroupMember();
        row.setGroupId(id);
        row.setStudentId(MEMBER);
        row.setStatus(StudyGroupMember.Status.REMOVED);
        memberships.saveAndFlush(row);
        mvc.perform(get("/api/study-groups").cookie(cookie(MEMBER))).andExpect(status().isOk())
                .andExpect(jsonPath("$[0].removed").value(true));
        mvc.perform(get("/api/study-groups").cookie(cookie(LEADER))).andExpect(status().isOk())
                .andExpect(jsonPath("$[0].removed").doesNotExist());
        mvc.perform(get("/api/study-groups")).andExpect(status().isOk())
                .andExpect(jsonPath("$[0].removed").doesNotExist());
    }

    @Test void anOfficerPutsMembersInWithoutAnApplication() throws Exception {
        long id = propose();
        add(id, MANAGER, MEMBER).andExpect(status().isConflict()); // still a proposal
        mvc.perform(post("/api/study-groups/{id}/approve", id).cookie(cookie(MANAGER)).header("Origin", ORIGIN))
                .andExpect(status().isOk());

        add(id, MANAGER, MEMBER).andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("APPROVED")).andExpect(jsonPath("$.role").value("MEMBER"));
        assertThat(notifications.findAll()).filteredOn(n -> MEMBER.equals(n.getRecipientStudentId()))
                .extracting(n -> n.getMessage()).containsExactly("자바 스터디의 멤버로 추가되었습니다.");
        add(id, MANAGER, MEMBER).andExpect(status().isConflict()); // already in
        add(id, MANAGER, "2026119999").andExpect(status().isNotFound());

        StudyGroup group = groups.findById(id).orElseThrow();
        add(id, MANAGER, MANAGER).andExpect(status().isConflict()); // two seats, both taken
        group.setCapacity(null);
        groups.saveAndFlush(group);
        add(id, MANAGER, ASSOCIATE).andExpect(status().isConflict()); // full members only
        // An officer who goes in is told to the leader like anyone else.
        add(id, MANAGER, MANAGER).andExpect(status().isOk());
        assertThat(notifications.findAll()).filteredOn(n -> LEADER.equals(n.getRecipientStudentId()))
                .extracting(n -> n.getMessage()).contains(MEMBER + "님이 멤버로 추가되었습니다.", MANAGER + "님이 멤버로 추가되었습니다.");
        assertThat(memberships.findByGroupIdAndStudentId(id, ASSOCIATE)).isEmpty();

        // A removal and an application are both settled by it, and an ended study can still be completed.
        StudyGroupMember row = memberships.findByGroupIdAndStudentId(id, MEMBER).orElseThrow();
        for (StudyGroupMember.Status before : java.util.List.of(StudyGroupMember.Status.REMOVED, StudyGroupMember.Status.PENDING)) {
            row.setStatus(before);
            memberships.saveAndFlush(row);
            group.setStatus(StudyGroup.Status.ENDED);
            groups.saveAndFlush(group);
            add(id, MANAGER, MEMBER).andExpect(status().isOk());
            assertThat(memberships.findByGroupIdAndStudentId(id, MEMBER).orElseThrow().getStatus())
                    .isEqualTo(StudyGroupMember.Status.APPROVED);
        }
    }

    @Test void onlyOfficersLookMembersUpAndPutThemIn() throws Exception {
        long id = propose();
        mvc.perform(post("/api/study-groups/{id}/approve", id).cookie(cookie(MANAGER)).header("Origin", ORIGIN))
                .andExpect(status().isOk());
        // The leader runs the study but may not try out student ids; the answer is the same for one that does not exist.
        for (String actor : java.util.List.of(LEADER, MEMBER, ASSOCIATE)) {
            add(id, actor, MEMBER).andExpect(status().isForbidden());
            add(id, actor, "2026119999").andExpect(status().isForbidden());
            mvc.perform(get("/api/study-groups/{id}/member-candidates", id).param("query", "20261124").cookie(cookie(actor)))
                    .andExpect(status().isForbidden());
        }
        mvc.perform(get("/api/study-groups/{id}/member-candidates", id).param("query", "20261124")).andExpect(status().isUnauthorized());
        assertThat(memberships.findByGroupIdAndStudentId(id, MEMBER)).isEmpty();

        JsonNode found = body(get("/api/study-groups/{id}/member-candidates", id).param("query", " 20261124 ").cookie(cookie(MANAGER)));
        assertThat(found.findValuesAsText("studentId")).containsExactly(LEADER, MEMBER, ASSOCIATE, MANAGER);
        assertThat(found.get(2).path("fullMember").asBoolean()).isFalse();
        assertThat(found.get(1).path("fullMember").asBoolean()).isTrue();
        assertThat(found.get(1).properties()).extracting(java.util.Map.Entry::getKey)
                .containsExactlyInAnyOrder("studentId", "name", "generation", "fullMember");
        assertThat(body(get("/api/study-groups/{id}/member-candidates", id).param("query", "2").cookie(cookie(MANAGER)))).isEmpty();
    }

    @Test void deletedLeaderLosesMembershipAndGroupIsEnded() throws Exception {
        long id = propose();
        save("removed", Member.Role.USER);
        studies.deleteDataForMember(LEADER);
        StudyGroup group = groups.findById(id).orElseThrow();
        assertThat(group.getLeaderStudentId()).isNull();
        assertThat(group.getStatus()).isEqualTo(StudyGroup.Status.ENDED);
        assertThat(memberships.findByGroupIdAndStudentId(id, LEADER)).isEmpty();
        mvc.perform(get("/api/study-groups/{id}/members", id).cookie(cookie(LEADER)))
                .andExpect(status().isForbidden());
        mvc.perform(get("/api/study-groups/{id}", id).cookie(cookie("removed")))
                .andExpect(status().isOk()).andExpect(jsonPath("$.leaderStudentId").value(nullValue()))
                .andExpect(jsonPath("$.leaderName").value("리더 없음")).andExpect(jsonPath("$.manager").value(false));
        mvc.perform(get("/api/study-groups").cookie(cookie(MANAGER)))
                .andExpect(status().isOk()).andExpect(jsonPath("$[0].leaderName").value("리더 없음"));
        mvc.perform(put("/api/study-groups/{id}/leader", id).cookie(cookie(LEADER)).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content("{\"studentId\":\"" + MEMBER + "\"}"))
                .andExpect(status().isForbidden());
        mvc.perform(put("/api/study-groups/{id}/leader", id).cookie(cookie(MANAGER)).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content("{\"studentId\":\"" + MEMBER + "\"}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.leaderStudentId").value(MEMBER))
                .andExpect(jsonPath("$.status").value("ENDED"));
        assertThat(memberships.findByGroupIdAndStudentId(id, MEMBER).orElseThrow().getRole())
                .isEqualTo(StudyGroupMember.Role.LEADER);
    }

    @Test void appointingPendingLeaderStartsAttendanceEligibilityAtApproval() throws Exception {
        long id = propose();
        mvc.perform(post("/api/study-groups/{id}/approve", id).cookie(cookie(MANAGER)).header("Origin", ORIGIN))
                .andExpect(status().isOk());
        mvc.perform(post("/api/study-groups/{id}/join", id).cookie(cookie(MEMBER)).header("Origin", ORIGIN))
                .andExpect(status().isOk());
        StudyGroupMember pending = memberships.findByGroupIdAndStudentId(id, MEMBER).orElseThrow();
        pending.setJoinedAt(LocalDateTime.now().minusDays(2));
        memberships.saveAndFlush(pending);
        mvc.perform(put("/api/study-groups/{id}/leader", id).cookie(cookie(MANAGER)).header("Origin", ORIGIN)
                        .contentType(MediaType.APPLICATION_JSON).content("{\"studentId\":\"" + MEMBER + "\"}"))
                .andExpect(status().isOk());
        StudyGroupMember promoted = memberships.findByGroupIdAndStudentId(id, MEMBER).orElseThrow();
        assertThat(promoted.getStatus()).isEqualTo(StudyGroupMember.Status.APPROVED);
        assertThat(promoted.getRole()).isEqualTo(StudyGroupMember.Role.LEADER);
        assertThat(promoted.getJoinedAt()).isAfter(LocalDateTime.now().minusMinutes(1));
    }

    @Test void plainMembersGetProfileLinksButNotEachOthersStudentIds() throws Exception {
        long id = propose();
        mvc.perform(post("/api/study-groups/{id}/approve", id).cookie(cookie(MANAGER)).header("Origin", ORIGIN))
                .andExpect(status().isOk());
        mvc.perform(post("/api/study-groups/{id}/join", id).cookie(cookie(MEMBER)).header("Origin", ORIGIN))
                .andExpect(status().isOk());
        mvc.perform(put("/api/study-groups/{id}/members/{studentId}", id, MEMBER).cookie(cookie(LEADER)).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content("{\"approved\":true}")).andExpect(status().isOk());

        mvc.perform(get("/api/study-groups/{id}", id).cookie(cookie(MEMBER))).andExpect(status().isOk())
                .andExpect(jsonPath("$.leaderStudentId").value(nullValue()))
                .andExpect(jsonPath("$.createdBy").value(nullValue()))
                .andExpect(jsonPath("$.leader").value(false))
                .andExpect(jsonPath("$.leaderProfileId").isString())
                .andExpect(jsonPath("$.myMembership.studentId").value(MEMBER));
        JsonNode seenByMember = body(get("/api/study-groups/{id}/members", id).cookie(cookie(MEMBER)));
        assertThat(seenByMember.size()).isEqualTo(2);
        for (JsonNode row : seenByMember) {
            assertThat(row.path("profileId").asText()).isNotBlank();
            assertThat(row.path("studentId").isNull()).isEqualTo(!MEMBER.equals(row.path("name").asText()));
        }

        mvc.perform(get("/api/study-groups/{id}", id).cookie(cookie(LEADER))).andExpect(status().isOk())
                .andExpect(jsonPath("$.leaderStudentId").value(LEADER))
                .andExpect(jsonPath("$.createdBy").value(LEADER))
                .andExpect(jsonPath("$.leader").value(true));
        assertThat(body(get("/api/study-groups/{id}/members", id).cookie(cookie(LEADER))).findValuesAsText("studentId"))
                .containsExactlyInAnyOrder(LEADER, MEMBER);
        mvc.perform(get("/api/study-groups/{id}", id).cookie(cookie(MANAGER))).andExpect(status().isOk())
                .andExpect(jsonPath("$.leaderStudentId").value(LEADER))
                .andExpect(jsonPath("$.createdBy").value(LEADER))
                .andExpect(jsonPath("$.leader").value(false));
        assertThat(body(get("/api/study-groups/{id}/members", id).cookie(cookie(MANAGER))).findValuesAsText("studentId"))
                .containsExactlyInAnyOrder(LEADER, MEMBER);
    }

    private JsonNode body(org.springframework.test.web.servlet.RequestBuilder request) throws Exception {
        return json.readTree(mvc.perform(request).andExpect(status().isOk()).andReturn().getResponse()
                .getContentAsString(StandardCharsets.UTF_8));
    }

    private org.springframework.test.web.servlet.ResultActions add(long id, String actor, String studentId) throws Exception {
        return mvc.perform(post("/api/study-groups/{id}/members", id).cookie(cookie(actor)).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content("{\"studentId\":\"" + studentId + "\"}"));
    }

    private long propose() throws Exception {
        byte[] body = mvc.perform(post("/api/study-groups").cookie(cookie(LEADER)).header("Origin", ORIGIN)
                        .contentType(MediaType.APPLICATION_JSON).content(write()))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsByteArray();
        JsonNode payload = json.readTree(new String(body, StandardCharsets.UTF_8));
        return payload.get("id").asLong();
    }

    @Test void clubCreationIsRateLimitedPerMember() throws Exception {
        save("2026112411", Member.Role.USER);
        for (int i = 0; i < StudyGroupService.CREATIONS_PER_HOUR; i++) {
            StudyGroup g = listed("종료 " + i, StudyGroup.Kind.CLUB, StudyGroup.Status.ENDED, false);
            g.setCreatedBy("2026112411");
            groups.save(g);
        }
        createClub("2026112411").andExpect(status().isTooManyRequests());
        createClub(LEADER).andExpect(status().isCreated());
    }

    @Test void openGroupsPerMemberAreCapped() throws Exception {
        save("2026112412", Member.Role.USER);
        for (int i = 0; i < StudyGroupService.MAX_OPEN_GROUPS_PER_MEMBER; i++) {
            StudyGroup g = new StudyGroup();
            g.setName("g" + i);
            g.setKind(StudyGroup.Kind.CLUB);
            g.setStatus(StudyGroup.Status.RECRUITING);
            g.setCreatedBy("2026112412");
            g.setTerm("2026-2");
            groups.save(g);
        }
        createClub("2026112412").andExpect(status().isConflict());
        // an ended group no longer counts
        StudyGroup ended = groups.findAll().stream().filter(g -> "g0".equals(g.getName())).findFirst().orElseThrow();
        ended.setStatus(StudyGroup.Status.ENDED);
        groups.saveAndFlush(ended);
        createClub("2026112412").andExpect(status().isCreated());
    }

    @Test void guestListIsFilteredInTheQuery() throws Exception {
        groups.save(listed("스터디 모집", StudyGroup.Kind.STUDY, StudyGroup.Status.RECRUITING, false));
        groups.save(listed("소모임 모집", StudyGroup.Kind.CLUB, StudyGroup.Status.RECRUITING, false));
        groups.save(listed("소모임 제안", StudyGroup.Kind.CLUB, StudyGroup.Status.PROPOSED, false));
        groups.save(listed("소모임 숨김", StudyGroup.Kind.CLUB, StudyGroup.Status.RECRUITING, true));
        mvc.perform(get("/api/study-groups").param("kind", "CLUB")).andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(1)).andExpect(jsonPath("$[0].name").value("소모임 모집"));
    }

    @Test void endedGroupsDoNotPushOlderOpenGroupsOffTheMemberList() throws Exception {
        StudyGroup open = listed("오래된 모집", StudyGroup.Kind.STUDY, StudyGroup.Status.RECRUITING, false);
        groups.save(open);
        for (int i = 0; i < StudyGroupService.MAX_LISTED; i++) {
            StudyGroup ended = listed("끝난 모임 " + i, StudyGroup.Kind.STUDY, StudyGroup.Status.ENDED, false);
            groups.save(ended);
            // One that really ran: an ended study with no round and no members is not listed at all.
            StudySession round = new StudySession();
            round.setGroupId(ended.getId());
            round.setRoundNo(1);
            round.setDate(java.time.LocalDate.of(2026, 12, 1));
            round.setTopic("첫 모임");
            rounds.save(round);
        }
        mvc.perform(get("/api/study-groups").param("kind", "STUDY").cookie(cookie(MEMBER))).andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(StudyGroupService.MAX_LISTED))
                .andExpect(jsonPath("$[0].name").value("오래된 모집"));
    }

    private org.springframework.test.web.servlet.ResultActions createClub(String actor) throws Exception {
        return mvc.perform(post("/api/study-groups").cookie(cookie(actor)).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content(write().replace("{", "{\"kind\":\"CLUB\",")));
    }

    private static StudyGroup listed(String name, StudyGroup.Kind kind, StudyGroup.Status status, boolean hidden) {
        StudyGroup g = new StudyGroup();
        g.setName(name);
        g.setKind(kind);
        g.setStatus(status);
        g.setHidden(hidden);
        g.setCreatedBy(LEADER);
        g.setTerm("2026-2");
        return g;
    }

    private static String write() {
        return "{\"name\":\"자바 스터디\",\"description\":\"함께 공부해요\",\"topicTags\":[\"Java\"],\"capacity\":2}";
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
