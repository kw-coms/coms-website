package com.coms.backend.controller;

import com.coms.backend.domain.Member;
import com.coms.backend.repository.MemberRepository;
import com.coms.backend.security.JwtTokenProvider;
import com.coms.backend.service.StorageService;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.servlet.http.Cookie;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.request.MockMultipartHttpServletRequestBuilder;
import org.springframework.web.server.ResponseStatusException;

import javax.sql.DataSource;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.time.ZoneOffset;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.context.annotation.Primary;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.Assertions.assertThrows;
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
        "spring.datasource.url=jdbc:h2:mem:team-project-test;MODE=PostgreSQL;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1"
})
@AutoConfigureMockMvc
@Import(TeamProjectIntegrationTest.ClockConfig.class)
class TeamProjectIntegrationTest {
    private static final ZoneId SEOUL = ZoneId.of("Asia/Seoul");

    /** 마감 경계를 초 단위로 확인하려고 시계를 고정한다. 평소에는 실제 시각을 따른다. */
    static final class MutableClock extends Clock {
        private volatile Instant fixed;
        @Override public ZoneId getZone() { return ZoneOffset.UTC; }
        @Override public Clock withZone(ZoneId zone) {
            MutableClock self = this;
            return new Clock() {
                @Override public ZoneId getZone() { return zone; }
                @Override public Clock withZone(ZoneId other) { return self.withZone(other); }
                @Override public Instant instant() { return self.instant(); }
            };
        }
        @Override public Instant instant() { return fixed != null ? fixed : Instant.now(); }
        void at(LocalDateTime seoulWallClock) { fixed = seoulWallClock.atZone(SEOUL).toInstant(); }
        void useRealTime() { fixed = null; }
    }

    @TestConfiguration
    static class ClockConfig {
        @Bean @Primary MutableClock testClock() { return new MutableClock(); }
    }

    @Autowired MutableClock clock;
    @Autowired com.coms.backend.repository.TeamProjectTeamRepository teamRepository;
    @Autowired org.springframework.transaction.PlatformTransactionManager transactionManager;
    @org.springframework.beans.factory.annotation.Value("${storage.location}") String storageLocation;

    private static final String ORIGIN = "https://coms.kw.ac.kr";
    private static final String ADMIN_API = "/api/admin/team-projects";
    private static final String API = "/api/team-projects";

    @Autowired MockMvc mvc;
    @Autowired MemberRepository members;
    @Autowired JwtTokenProvider tokens;
    @Autowired StorageService storage;
    @Autowired DataSource dataSource;
    private final ObjectMapper json = new ObjectMapper();
    private Cookie admin;
    private Cookie alice;
    private Cookie bob;
    private Cookie carol;
    private Cookie outsider;

    @BeforeEach
    void reset() {
        clock.useRealTime();
        JdbcTemplate jdbc = new JdbcTemplate(dataSource);
        for (String stored : jdbc.queryForList("SELECT stored_name FROM team_project_submission_files", String.class)) storage.delete(stored);
        for (String table : List.of("team_project_submission_files", "team_project_submission_links", "team_project_submissions",
                "team_project_members", "team_project_teams", "team_project_milestones", "team_projects")) {
            jdbc.update("DELETE FROM " + table);
        }
        members.deleteAll();
        admin = account(Member.Role.ADMIN, "chair", "회장", "30");
        alice = account(Member.Role.USER, "alice", "앨리스", "31");
        bob = account(Member.Role.USER, "bob", "밥", "31");
        carol = account(Member.Role.USER, "carol", "캐럴", "32");
        outsider = account(Member.Role.USER, "outsider", "외부인", "33");
    }

    // ---- 권한 -----------------------------------------------------------------------------

    @Test
    void anonymousIsRejectedEverywhereAndNonAdminsCannotManage() throws Exception {
        long program = createProgram("팀프");
        mvc.perform(get(API)).andExpect(status().isUnauthorized());
        mvc.perform(get(API + "/" + program)).andExpect(status().isUnauthorized());
        mvc.perform(get(API + "/" + program + "/teams/1/submissions")).andExpect(status().isUnauthorized());
        mvc.perform(post(ADMIN_API).header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON)
                .content("{\"title\":\"x\"}")).andExpect(status().isUnauthorized());
        for (Cookie member : new Cookie[]{alice, outsider}) {
            mvc.perform(post(ADMIN_API).cookie(member).header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON)
                    .content("{\"title\":\"x\"}")).andExpect(status().isForbidden());
            mvc.perform(get(ADMIN_API + "/" + program + "/board").cookie(member)).andExpect(status().isForbidden());
            mvc.perform(post(ADMIN_API + "/" + program + "/milestones").cookie(member).header("Origin", ORIGIN)
                    .contentType(MediaType.APPLICATION_JSON).content("{\"title\":\"x\"}")).andExpect(status().isForbidden());
            mvc.perform(post(ADMIN_API + "/" + program + "/teams").cookie(member).header("Origin", ORIGIN)
                    .contentType(MediaType.APPLICATION_JSON).content("{\"name\":\"x\"}")).andExpect(status().isForbidden());
        }
    }

    @Test
    void permissionMatrixForReadingSubmittingAndDownloading() throws Exception {
        Fixture f = fixture();
        long fileId = submitWithFile(alice, f, f.teamA, f.proposal, "계획", "report.pdf", "application/pdf", "%PDF-1.4 hello").path("files").get(0).path("id").asLong();
        String file = API + "/" + f.program + "/teams/" + f.teamA + "/milestones/" + f.proposal + "/submission/files/" + fileId;
        String list = API + "/" + f.program + "/teams/" + f.teamA + "/submissions";

        // 팀원: 읽기·제출·다운로드 가능
        mvc.perform(get(list).cookie(alice)).andExpect(status().isOk()).andExpect(jsonPath("$.length()").value(1));
        mvc.perform(get(file).cookie(bob)).andExpect(status().isOk());
        // 같은 프로그램의 다른 팀원과 회원이 아닌 사람은 읽기·내려받기·제출 모두 403
        for (Cookie stranger : new Cookie[]{carol, outsider}) {
            mvc.perform(get(list).cookie(stranger)).andExpect(status().isForbidden());
            mvc.perform(get(file).cookie(stranger)).andExpect(status().isForbidden());
            submitRaw(stranger, f.program, f.teamA, f.proposal, "침입", List.of()).andExpect(status().isForbidden());
        }
        // 회장은 팀원이 아니어도 읽기·다운로드 가능, 제출은 팀원만
        mvc.perform(get(list).cookie(admin)).andExpect(status().isOk());
        mvc.perform(get(file).cookie(admin)).andExpect(status().isOk());
        submitRaw(admin, f.program, f.teamA, f.proposal, "대리 제출", List.of()).andExpect(status().isForbidden());
        // 익명
        mvc.perform(get(file)).andExpect(status().isUnauthorized());
        submitRaw(null, f.program, f.teamA, f.proposal, "익명", List.of()).andExpect(status().isUnauthorized());
        // 회원이면 누구나 일정·팀 목록은 보되 학번은 보지 못한다. 회장은 학번을 본다.
        mvc.perform(get(API + "/" + f.program).cookie(outsider)).andExpect(status().isOk())
                .andExpect(jsonPath("$.teams.length()").value(2))
                .andExpect(jsonPath("$.teams[0].members[0].name").value("앨리스"))
                .andExpect(jsonPath("$.teams[0].members[0].studentId").doesNotExist())
                .andExpect(jsonPath("$.myTeamId").doesNotExist());
        mvc.perform(get(API + "/" + f.program).cookie(alice)).andExpect(jsonPath("$.myTeamId").value(f.teamA));
        mvc.perform(get(API + "/" + f.program).cookie(admin)).andExpect(jsonPath("$.teams[0].members[0].studentId").value("alice"));
        mvc.perform(get(API).cookie(alice)).andExpect(jsonPath("$[0].myTeamName").value("A팀"));
        mvc.perform(get(API).cookie(outsider)).andExpect(jsonPath("$[0].myTeamId").doesNotExist());
    }

    // ---- 팀·팀원 ---------------------------------------------------------------------------

    @Test
    void aMemberJoinsAtMostOneTeamPerProgramAndMustBeARealMember() throws Exception {
        Fixture f = fixture();
        addMember(f.program, f.teamB, "alice").andExpect(status().isConflict())
                .andExpect(jsonPath("$.message").value("이미 이 프로그램의 팀에 속한 회원입니다."));
        addMember(f.program, f.teamA, "alice").andExpect(status().isConflict());
        addMember(f.program, f.teamB, "ghost").andExpect(status().isNotFound());
        // 다른 프로그램에서는 다른 팀에 들어갈 수 있다.
        long other = createProgram("다른 시즌");
        long otherTeam = createTeam(other, "Z팀");
        addMember(other, otherTeam, "alice").andExpect(status().isCreated())
                .andExpect(jsonPath("$.name").value("앨리스"));
        // 빼면 다시 다른 팀에 넣을 수 있다.
        mvc.perform(delete(ADMIN_API + "/" + f.program + "/teams/" + f.teamA + "/members/alice").cookie(admin).header("Origin", ORIGIN))
                .andExpect(status().isNoContent());
        addMember(f.program, f.teamB, "alice").andExpect(status().isCreated());
        // 같은 이름의 팀은 만들 수 없다(대소문자 무시).
        mvc.perform(post(ADMIN_API + "/" + f.program + "/teams").cookie(admin).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content("{\"name\":\"b팀\"}")).andExpect(status().isConflict());
        mvc.perform(put(ADMIN_API + "/" + f.program + "/teams/" + f.teamB).cookie(admin).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content("{\"name\":\"B팀 개명\",\"topic\":\"새 주제\",\"intro\":\"소개\"}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.name").value("B팀 개명"));
    }

    @Test
    void submissionFileCountAndSizeAreLimited() throws Exception {
        Fixture f = fixture();
        List<MockMultipartFile> eleven = new java.util.ArrayList<>();
        for (int i = 0; i < 11; i++) eleven.add(new MockMultipartFile("files", "f" + i + ".txt", "text/plain", "x".getBytes()));
        submitRaw(alice, f.program, f.teamA, f.proposal, "많음", eleven, "https://a.example").andExpect(status().isBadRequest());
        MockMultipartFile big = new MockMultipartFile("files", "big.bin", "application/octet-stream", new byte[26 * 1024 * 1024]);
        submitRaw(alice, f.program, f.teamA, f.proposal, "큼", List.of(big), "https://a.example")
                .andExpect(status().isPayloadTooLarge());
        List<MockMultipartFile> tenFine = eleven.subList(0, 10);
        submitRaw(alice, f.program, f.teamA, f.proposal, "열 개", tenFine, "https://a.example").andExpect(status().isOk());
        // the ten already attached leave no room for an eleventh
        submitRaw(alice, f.program, f.teamA, f.proposal, "열한 개", List.of(eleven.get(10)), "https://a.example")
                .andExpect(status().isBadRequest());
    }

    @Test
    void aTextOnlyEditOfAnOverLimitSubmissionStillWorks() throws Exception {
        Fixture f = fixture();
        List<MockMultipartFile> ten = new java.util.ArrayList<>();
        for (int i = 0; i < 10; i++) ten.add(new MockMultipartFile("files", "f" + i + ".txt", "text/plain", "x".getBytes()));
        submitRaw(alice, f.program, f.teamA, f.proposal, "열 개", ten, "https://a.example").andExpect(status().isOk());
        // an older submission can hold more than the current limit
        JdbcTemplate jdbc = new JdbcTemplate(dataSource);
        Long submissionId = jdbc.queryForObject("SELECT submission_id FROM team_project_submission_files WHERE original_name = 'f0.txt' "
                + "AND submission_id IN (SELECT id FROM team_project_submissions WHERE team_id = ?)", Long.class, f.teamA);
        int inserted = jdbc.update("INSERT INTO team_project_submission_files "
                + "(submission_id, original_name, mime_type, file_size, stored_name, uploaded_by, uploaded_at) "
                + "SELECT submission_id, 'old.txt', mime_type, file_size, 'old-stored', uploaded_by, uploaded_at "
                + "FROM team_project_submission_files WHERE submission_id = ? AND original_name = 'f0.txt'", submissionId);
        assertThat(inserted).isEqualTo(1);
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM team_project_submission_files WHERE submission_id = ?", Integer.class, submissionId))
                .isEqualTo(11);
        submitRaw(alice, f.program, f.teamA, f.proposal, "본문만 고침", List.of(), "https://a.example").andExpect(status().isOk());
        // adding one more is still refused
        submitRaw(alice, f.program, f.teamA, f.proposal, "하나 더", List.of(ten.get(0)), "https://a.example")
                .andExpect(status().isBadRequest());
    }

    // ---- 제출 ------------------------------------------------------------------------------

    @Test
    void anyFileTypeIsAcceptedAndServedOnlyAsAnAttachment() throws Exception {
        Fixture f = fixture();
        String hostile = "../../<script>alert(1)</script>\"\r\nx.html";
        MockMultipartFile html = new MockMultipartFile("files", hostile, "text/html", "<script>alert(1)</script>".getBytes(StandardCharsets.UTF_8));
        MockMultipartFile svg = new MockMultipartFile("files", "logo.svg", "image/svg+xml", "<svg onload=alert(1)/>".getBytes(StandardCharsets.UTF_8));
        MockMultipartFile exe = new MockMultipartFile("files", "setup.exe", "application/x-msdownload", new byte[]{'M', 'Z', 1, 2});
        MockMultipartFile bare = new MockMultipartFile("files", "Makefile", "application/octet-stream", "all:".getBytes(StandardCharsets.UTF_8));
        MockMultipartFile unusual = new MockMultipartFile("files", "demo.mp4.zzz", "application/x-never-heard-of", "x".getBytes(StandardCharsets.UTF_8));
        JsonNode saved = json(submitRaw(alice, f.program, f.teamA, f.final_, "최종본", List.of(html, svg, exe, bare, unusual),
                "https://github.com/coms/app", "https://example.com/demo").andExpect(status().isOk())
                .andExpect(jsonPath("$.files.length()").value(5)).andExpect(jsonPath("$.links.length()").value(2))
                .andExpect(jsonPath("$.submittedByName").value("앨리스")));
        assertThat(saved.path("files")).extracting(node -> node.path("originalName").asText()).noneMatch(name -> name.contains("/") || name.contains("\n") || name.contains("\""));

        for (JsonNode file : saved.path("files")) {
            mvc.perform(get(file.path("downloadUrl").asText()).cookie(bob)).andExpect(status().isOk())
                    .andExpect(header().string("X-Content-Type-Options", "nosniff"))
                    .andExpect(header().string("Content-Disposition", org.hamcrest.Matchers.startsWith("attachment")))
                    .andExpect(header().string("Content-Type", org.hamcrest.Matchers.not(org.hamcrest.Matchers.containsStringIgnoringCase("html"))))
                    .andExpect(header().string("Content-Type", org.hamcrest.Matchers.not(org.hamcrest.Matchers.containsStringIgnoringCase("svg"))));
        }
        mvc.perform(get(saved.path("files").get(0).path("downloadUrl").asText()).cookie(alice))
                .andExpect(content().string("<script>alert(1)</script>"))
                .andExpect(header().string("Content-Type", "application/octet-stream"));
        // 저장 경로에 클라이언트 파일명이 들어가지 않는다.
        JdbcTemplate jdbc = new JdbcTemplate(dataSource);
        assertThat(jdbc.queryForList("SELECT stored_name FROM team_project_submission_files", String.class))
                .hasSize(5).allMatch(name -> name.matches("[0-9a-f\\-]{36}\\.bin"));
    }

    @Test
    void membersEditReplaceAndRemoveWithoutLosingTheirSubmissionIdentity() throws Exception {
        Fixture f = fixture();
        // 다른 테스트가 고정해 둔 시계에 기대지 않고, 수정 시각이 실제로 뒤로 가게 시계를 직접 옮긴다.
        LocalDateTime start = LocalDateTime.now(SEOUL).withNano(0);
        clock.at(start);
        JsonNode first = json(submitRaw(alice, f.program, f.teamA, f.proposal, "초안", List.of(
                new MockMultipartFile("files", "a.txt", "text/plain", "a".getBytes()),
                new MockMultipartFile("files", "b.txt", "text/plain", "b".getBytes())), "https://a.example").andExpect(status().isOk()));
        long keep = first.path("files").get(0).path("id").asLong();
        long drop = first.path("files").get(1).path("id").asLong();
        clock.at(start.plusMinutes(1));
        // 다른 팀원이 본문·링크를 바꾸고 파일 하나를 빼고 하나를 더한다.
        MockMultipartHttpServletRequestBuilder edit = multipartPut(bob, f.program, f.teamA, f.proposal)
                .file(new MockMultipartFile("files", "c.txt", "text/plain", "c".getBytes()))
                .param("body", "수정본").param("links", "https://b.example", "https://c.example").param("removeFileIds", String.valueOf(drop));
        JsonNode edited = json(mvc.perform(edit).andExpect(status().isOk()).andExpect(jsonPath("$.body").value("수정본"))
                .andExpect(jsonPath("$.links.length()").value(2)).andExpect(jsonPath("$.files.length()").value(2))
                .andExpect(jsonPath("$.submittedByName").value("앨리스")).andExpect(jsonPath("$.updatedByName").value("밥")));
        assertThat(edited.path("id").asLong()).isEqualTo(first.path("id").asLong());
        assertThat(edited.path("files").get(0).path("id").asLong()).isEqualTo(keep);
        assertThat(edited.path("submittedAt").asText()).isEqualTo(first.path("submittedAt").asText());
        assertThat(edited.path("updatedAt").asText()).isNotEqualTo(first.path("updatedAt").asText());
        // 빠진 파일은 더 이상 받을 수 없고 저장소에서도 지워진다.
        mvc.perform(get(API + "/" + f.program + "/teams/" + f.teamA + "/milestones/" + f.proposal + "/submission/files/" + drop).cookie(alice))
                .andExpect(status().isNotFound());
        assertThat(new JdbcTemplate(dataSource).queryForObject("SELECT COUNT(*) FROM team_project_submission_files", Integer.class)).isEqualTo(2);
        // 남의 제출 파일 번호로 지우려 하면 거절.
        multipartPutRun(alice, f.program, f.teamA, f.proposal, "x", "removeFileIds", "999999").andExpect(status().isBadRequest());
        // 모두 비우면 거절, 제출 삭제는 가능.
        mvc.perform(multipartPut(alice, f.program, f.teamA, f.proposal).param("body", "")
                .param("removeFileIds", String.valueOf(keep), String.valueOf(edited.path("files").get(1).path("id").asLong()))).andExpect(status().isBadRequest());
        mvc.perform(delete(API + "/" + f.program + "/teams/" + f.teamA + "/milestones/" + f.proposal + "/submission")
                .cookie(alice).header("Origin", ORIGIN)).andExpect(status().isNoContent());
        assertThat(new JdbcTemplate(dataSource).queryForObject("SELECT COUNT(*) FROM team_project_submission_files", Integer.class)).isZero();
        mvc.perform(get(API + "/" + f.program + "/teams/" + f.teamA + "/submissions").cookie(alice)).andExpect(jsonPath("$.length()").value(0));
    }

    @Test
    void lateSubmissionsAreAcceptedAndFlagged() throws Exception {
        Fixture f = fixture();
        submitRaw(alice, f.program, f.teamA, f.proposal, "마감 후", List.of()).andExpect(status().isOk())
                .andExpect(jsonPath("$.late").value(true)).andExpect(jsonPath("$.editedAfterDue").value(true));
        submitRaw(alice, f.program, f.teamA, f.final_, "마감 전", List.of()).andExpect(status().isOk())
                .andExpect(jsonPath("$.late").value(false));
        // 마감이 없는 일정은 늦을 수 없다.
        long open = createMilestone(f.program, "자유 제출", null, null, true);
        submitRaw(bob, f.program, f.teamB, open, "아무 때나", List.of()).andExpect(status().isForbidden());
        submitRaw(carol, f.program, f.teamB, open, "아무 때나", List.of()).andExpect(status().isOk()).andExpect(jsonPath("$.late").value(false));

        JsonNode board = json(mvc.perform(get(ADMIN_API + "/" + f.program + "/board").cookie(admin)).andExpect(status().isOk()));
        assertThat(board.path("milestones")).hasSize(3);   // 제출을 받는 일정만 열이 된다
        JsonNode teamA = board.path("teams").get(0);
        assertThat(teamA.path("name").asText()).isEqualTo("A팀");
        assertThat(teamA.path("memberCount").asInt()).isEqualTo(2);
        assertThat(teamA.path("cells").get(0).path("status").asText()).isEqualTo("LATE");
        assertThat(teamA.path("cells").get(1).path("status").asText()).isEqualTo("SUBMITTED");
        assertThat(teamA.path("cells").get(2).path("status").asText()).isEqualTo("MISSING");
        assertThat(board.path("teams").get(1).path("cells").get(0).path("status").asText()).isEqualTo("MISSING");
        assertThat(board.path("teams").get(1).path("cells").get(2).path("status").asText()).isEqualTo("SUBMITTED");
    }

    @Test
    void submissionRulesRejectBadInputClosedProgramsAndNonSubmittableMilestones() throws Exception {
        Fixture f = fixture();
        submitRaw(alice, f.program, f.teamA, f.noSubmit, "안 받는 일정", List.of()).andExpect(status().isConflict());
        submitRaw(alice, f.program, f.teamA, f.proposal, "  ", List.of()).andExpect(status().isBadRequest());
        submitRaw(alice, f.program, f.teamA, f.proposal, "링크", List.of(), "javascript:alert(1)").andExpect(status().isBadRequest());
        submitRaw(alice, f.program, f.teamA, f.proposal, "링크", List.of(), "ftp://example.com/a").andExpect(status().isBadRequest());
        submitRaw(alice, f.program, f.teamA, f.proposal, "x".repeat(20001), List.of()).andExpect(status().isBadRequest());
        submitRaw(alice, f.program, f.teamA, f.proposal, "빈 파일", List.of(new MockMultipartFile("files", "empty.txt", "text/plain", new byte[0])))
                .andExpect(status().isBadRequest());
        submitRaw(alice, f.program, f.teamA, 99999L, "없는 일정", List.of()).andExpect(status().isNotFound());
        // 링크만, 파일만으로도 제출할 수 있고 링크 개수에는 제한이 없다.
        String[] manyLinks = java.util.stream.IntStream.range(0, 30).mapToObj(i -> "https://example.com/" + i).toArray(String[]::new);
        submitRaw(alice, f.program, f.teamA, f.proposal, "", List.of(), manyLinks).andExpect(status().isOk())
                .andExpect(jsonPath("$.links.length()").value(30));
        submitRaw(bob, f.program, f.teamA, f.final_, "", List.of(new MockMultipartFile("files", "only.bin", "application/octet-stream", new byte[]{1}))).andExpect(status().isOk());
        // 닫힌 프로그램은 읽기 전용.
        mvc.perform(put(ADMIN_API + "/" + f.program).cookie(admin).header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON)
                .content("{\"title\":\"팀프\",\"description\":\"설명\",\"open\":false}")).andExpect(status().isOk());
        submitRaw(alice, f.program, f.teamA, f.proposal, "닫힌 뒤", List.of()).andExpect(status().isConflict());
        mvc.perform(get(API + "/" + f.program + "/teams/" + f.teamA + "/submissions").cookie(alice)).andExpect(status().isOk());
    }

    // ---- 일정 · 삭제 -----------------------------------------------------------------------

    @Test
    void milestonesReorderAndDeletingThemRemovesTheirFiles() throws Exception {
        Fixture f = fixture();
        submitWithFile(alice, f, f.teamA, f.proposal, "계획", "plan.txt", "text/plain", "plan");
        mvc.perform(put(ADMIN_API + "/" + f.program + "/milestones/order").cookie(admin).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content("{\"ids\":[" + f.final_ + "," + f.noSubmit + "," + f.proposal + "]}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$[0].id").value(f.final_)).andExpect(jsonPath("$[2].id").value(f.proposal));
        mvc.perform(put(ADMIN_API + "/" + f.program + "/milestones/order").cookie(admin).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content("{\"ids\":[" + f.final_ + "]}")).andExpect(status().isBadRequest());
        mvc.perform(get(API + "/" + f.program).cookie(alice)).andExpect(jsonPath("$.milestones[0].id").value(f.final_));
        mvc.perform(post(ADMIN_API + "/" + f.program + "/milestones").cookie(admin).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"title\":\"역전\",\"startsAt\":\"2026-12-02T00:00:00\",\"dueAt\":\"2026-12-01T00:00:00\"}")).andExpect(status().isBadRequest());

        String stored = new JdbcTemplate(dataSource).queryForObject("SELECT stored_name FROM team_project_submission_files", String.class);
        assertThat(storage.load(stored).exists()).isTrue();
        mvc.perform(delete(ADMIN_API + "/" + f.program + "/milestones/" + f.proposal).cookie(admin).header("Origin", ORIGIN)).andExpect(status().isNoContent());
        assertThrows(ResponseStatusException.class, () -> storage.load(stored));
        assertThat(new JdbcTemplate(dataSource).queryForObject("SELECT COUNT(*) FROM team_project_submissions", Integer.class)).isZero();
    }

    @Test
    void deletingATeamOrProgramCascadesAndCleansStoredFiles() throws Exception {
        Fixture f = fixture();
        submitWithFile(alice, f, f.teamA, f.proposal, "A", "a.txt", "text/plain", "a");
        submitWithFile(carol, f, f.teamB, f.final_, "B", "b.txt", "text/plain", "b");
        List<String> stored = new JdbcTemplate(dataSource).queryForList("SELECT stored_name FROM team_project_submission_files", String.class);
        assertThat(stored).hasSize(2);
        mvc.perform(delete(ADMIN_API + "/" + f.program + "/teams/" + f.teamA).cookie(admin).header("Origin", ORIGIN)).andExpect(status().isNoContent());
        assertThat(new JdbcTemplate(dataSource).queryForObject("SELECT COUNT(*) FROM team_project_submission_files", Integer.class)).isEqualTo(1);
        mvc.perform(delete(ADMIN_API + "/" + f.program).cookie(admin).header("Origin", ORIGIN)).andExpect(status().isNoContent());
        for (String name : stored) assertThrows(ResponseStatusException.class, () -> storage.load(name));
        for (String table : List.of("team_projects", "team_project_milestones", "team_project_teams", "team_project_members",
                "team_project_submissions", "team_project_submission_links", "team_project_submission_files")) {
            assertThat(new JdbcTemplate(dataSource).queryForObject("SELECT COUNT(*) FROM " + table, Integer.class)).as(table).isZero();
        }
        mvc.perform(get(API + "/" + f.program).cookie(alice)).andExpect(status().isNotFound());
    }

    // ---- 마감 경계 · 종일 · 삭제 규칙 ---------------------------------------------------------

    @Test
    void lateIsJudgedByTheSecondAgainstSeoulTimeAndAllDayDueRunsToTheEndOfTheDay() throws Exception {
        Fixture f = fixture();
        LocalDateTime due = LocalDateTime.of(2030, 12, 26, 23, 59, 0);
        long timed = createMilestone(f.program, "정각 마감", null, due, true);
        long allDay = createMilestone(f.program, "종일 마감", null, LocalDateTime.of(2030, 12, 26, 15, 30), true, true);
        clock.at(due);
        submitRaw(alice, f.program, f.teamA, timed, "정각", List.of()).andExpect(status().isOk()).andExpect(jsonPath("$.late").value(false));
        clock.at(due.plusSeconds(1));
        submitRaw(carol, f.program, f.teamB, timed, "1초 뒤", List.of()).andExpect(status().isOk()).andExpect(jsonPath("$.late").value(true));
        // 정각에 낸 제출을 마감 뒤에 고쳐도 늦은 제출이 되지는 않고, 마감 후 수정으로만 표시된다.
        submitRaw(bob, f.program, f.teamA, timed, "마감 뒤 수정", List.of()).andExpect(status().isOk())
                .andExpect(jsonPath("$.late").value(false)).andExpect(jsonPath("$.editedAfterDue").value(true));

        clock.at(LocalDateTime.of(2030, 12, 26, 23, 59, 59));
        submitRaw(alice, f.program, f.teamA, allDay, "종일 막판", List.of()).andExpect(status().isOk()).andExpect(jsonPath("$.late").value(false));
        clock.at(LocalDateTime.of(2030, 12, 27, 0, 0, 0));
        submitRaw(carol, f.program, f.teamB, allDay, "다음 날", List.of()).andExpect(status().isOk()).andExpect(jsonPath("$.late").value(true));

        JsonNode board = json(mvc.perform(get(ADMIN_API + "/" + f.program + "/board").cookie(admin)).andExpect(status().isOk()));
        JsonNode cells = board.path("teams").get(0).path("cells");
        assertThat(cells.get(2).path("status").asText()).isEqualTo("SUBMITTED");
        assertThat(cells.get(2).path("editedAfterDue").asBoolean()).isTrue();
        assertThat(board.path("teams").get(1).path("cells").get(2).path("status").asText()).isEqualTo("LATE");
    }

    @Test
    void allDayMilestonesKeepOnlyTheDateAndRejectReversedRanges() throws Exception {
        Fixture f = fixture();
        mvc.perform(post(ADMIN_API + "/" + f.program + "/milestones").cookie(admin).header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON)
                .content("{\"title\":\"시험·보강\",\"allDay\":true,\"startsAt\":\"2030-12-08T13:45:00\",\"dueAt\":\"2030-12-21T09:10:00\"}"))
                .andExpect(status().isCreated()).andExpect(jsonPath("$.allDay").value(true))
                .andExpect(jsonPath("$.startsAt").value("2030-12-08T00:00:00")).andExpect(jsonPath("$.dueAt").value("2030-12-21T00:00:00"));
        mvc.perform(post(ADMIN_API + "/" + f.program + "/milestones").cookie(admin).header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON)
                .content("{\"title\":\"역전\",\"allDay\":true,\"startsAt\":\"2030-12-21T00:00:00\",\"dueAt\":\"2030-12-08T00:00:00\"}"))
                .andExpect(status().isBadRequest());
        mvc.perform(get(API + "/" + f.program).cookie(alice)).andExpect(jsonPath("$.maxFileBytes").value(25L * 1024 * 1024))
                .andExpect(jsonPath("$.maxRequestBytes").value(100L * 1024 * 1024))
                .andExpect(jsonPath("$.maxFiles").value(10));
    }

    @Test
    void deletingASubmissionIsLockedForMembersOfClosedProgramsButNotForAdmins() throws Exception {
        Fixture f = fixture();
        submitRaw(alice, f.program, f.teamA, f.proposal, "계획", List.of(new MockMultipartFile("files", "a.txt", "text/plain", "a".getBytes()))).andExpect(status().isOk());
        submitRaw(carol, f.program, f.teamB, f.final_, "최종", List.of()).andExpect(status().isOk());
        String deleteA = API + "/" + f.program + "/teams/" + f.teamA + "/milestones/" + f.proposal + "/submission";
        setOpen(f.program, false);
        mvc.perform(delete(deleteA).cookie(alice).header("Origin", ORIGIN)).andExpect(status().isConflict());
        mvc.perform(get(API + "/" + f.program + "/teams/" + f.teamA + "/submissions").cookie(alice)).andExpect(jsonPath("$.length()").value(1));
        // 닫힌 프로그램은 다시 열면 고칠 수 있고, 지난 제출은 그대로다.
        setOpen(f.program, true);
        submitRaw(bob, f.program, f.teamA, f.proposal, "다시 열린 뒤", List.of()).andExpect(status().isOk()).andExpect(jsonPath("$.files.length()").value(1));
        // 제출을 받지 않게 바뀐 일정의 제출도 팀원은 지울 수 없다.
        mvc.perform(put(ADMIN_API + "/" + f.program + "/milestones/" + f.proposal).cookie(admin).header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON)
                .content("{\"title\":\"개발 계획서\",\"submittable\":false}")).andExpect(status().isOk());
        mvc.perform(delete(deleteA).cookie(alice).header("Origin", ORIGIN)).andExpect(status().isConflict());
        // 회장은 닫힌 프로그램에서도, 다른 팀의 제출도 지울 수 있다.
        setOpen(f.program, false);
        mvc.perform(delete(deleteA).cookie(admin).header("Origin", ORIGIN)).andExpect(status().isNoContent());
        mvc.perform(delete(API + "/" + f.program + "/teams/" + f.teamB + "/milestones/" + f.final_ + "/submission").cookie(admin).header("Origin", ORIGIN))
                .andExpect(status().isNoContent());
        assertThat(new JdbcTemplate(dataSource).queryForObject("SELECT COUNT(*) FROM team_project_submission_files", Integer.class)).isZero();
        // 다른 팀원이 아닌 회원은 여전히 403.
        mvc.perform(delete(deleteA).cookie(carol).header("Origin", ORIGIN)).andExpect(status().isForbidden());
    }

    @Test
    void archivedLateSubmissionsRemainTeamOnlyAndAdminsCanSetTimingWithoutChangingTimestamps() throws Exception {
        Fixture f = fixture();
        setOpen(f.program, false);
        submitRaw(alice, f.program, f.teamA, f.final_, "마감 뒤", List.of()).andExpect(status().isConflict());

        mvc.perform(put(ADMIN_API + "/" + f.program).cookie(admin).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON)
                .content("""
                        {"title":"테스트 팀프","open":false,"allowLateSubmissions":true}
                        """))
                .andExpect(status().isOk()).andExpect(jsonPath("$.open").value(false))
                .andExpect(jsonPath("$.allowLateSubmissions").value(true));
        mvc.perform(get(API + "/" + f.program).cookie(alice))
                .andExpect(jsonPath("$.open").value(false)).andExpect(jsonPath("$.allowLateSubmissions").value(true));
        submitRaw(carol, f.program, f.teamA, f.final_, "다른 팀", List.of()).andExpect(status().isForbidden());
        submitRaw(alice, f.program, f.teamA, f.noSubmit, "제출 없는 일정", List.of()).andExpect(status().isConflict());

        // The milestone itself is in the future, but the archive window controls the first submission.
        submitRaw(alice, f.program, f.teamA, f.final_, "결과물", List.of())
                .andExpect(status().isOk()).andExpect(jsonPath("$.late").value(true))
                .andExpect(jsonPath("$.timing").value("AUTOMATIC"));
        JsonNode first = json(mvc.perform(get(API + "/" + f.program + "/teams/" + f.teamA + "/submissions")
                .cookie(alice)).andExpect(status().isOk())).get(0);
        String submission = "/" + f.program + "/teams/" + f.teamA + "/milestones/" + f.final_ + "/submission";
        String timingPath = ADMIN_API + submission + "/timing";
        mvc.perform(delete(API + submission).cookie(alice).header("Origin", ORIGIN)).andExpect(status().isConflict());
        mvc.perform(put(timingPath).cookie(alice).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content("{\"timing\":\"ON_TIME\"}"))
                .andExpect(status().isForbidden());
        mvc.perform(put(timingPath).cookie(admin).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content("{\"timing\":\"ON_TIME\"}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.timing").value("ON_TIME"))
                .andExpect(jsonPath("$.late").value(false))
                .andExpect(jsonPath("$.submittedAt").value(first.path("submittedAt").asText()))
                .andExpect(jsonPath("$.updatedAt").value(first.path("updatedAt").asText()));
        mvc.perform(get(ADMIN_API + "/" + f.program + "/board").cookie(admin))
                .andExpect(jsonPath("$.teams[0].cells[1].status").value("SUBMITTED"))
                .andExpect(jsonPath("$.teams[0].cells[1].timing").value("ON_TIME"));
        mvc.perform(put(timingPath).cookie(admin).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content("{\"timing\":\"LATE\"}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.late").value(true));

        setOpen(f.program, true);
        mvc.perform(put(timingPath).cookie(admin).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content("{\"timing\":\"AUTOMATIC\"}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.late").value(true));
        mvc.perform(get(API + "/" + f.program + "/teams/" + f.teamA + "/submissions").cookie(bob))
                .andExpect(jsonPath("$[0].late").value(true)).andExpect(jsonPath("$[0].body").value("결과물"));
    }

    @Test
    void oneRequestCanAddSeveralFilesAndRemoveSomeAndTextAndLinkLimitsHold() throws Exception {
        Fixture f = fixture();
        JsonNode first = json(submitRaw(alice, f.program, f.teamA, f.proposal, "v1", List.of(
                new MockMultipartFile("files", "1.txt", "text/plain", "1".getBytes()),
                new MockMultipartFile("files", "2.txt", "text/plain", "2".getBytes()),
                new MockMultipartFile("files", "3.txt", "text/plain", "3".getBytes()))).andExpect(status().isOk()));
        String removeId = String.valueOf(first.path("files").get(1).path("id").asLong());
        JsonNode second = json(mvc.perform(multipartPut(bob, f.program, f.teamA, f.proposal)
                .file(new MockMultipartFile("files", "4.bin", "application/octet-stream", "4".getBytes()))
                .file(new MockMultipartFile("files", "5.bin", "application/octet-stream", "5".getBytes()))
                .param("body", "v2").param("removeFileIds", removeId)).andExpect(status().isOk()));
        assertThat(second.path("files")).extracting(node -> node.path("originalName").asText()).containsExactly("1.txt", "3.txt", "4.bin", "5.bin");
        assertThat(new JdbcTemplate(dataSource).queryForObject("SELECT COUNT(*) FROM team_project_submission_files", Integer.class)).isEqualTo(4);

        submitRaw(alice, f.program, f.teamA, f.final_, "x".repeat(20000), List.of()).andExpect(status().isOk());
        submitRaw(alice, f.program, f.teamA, f.final_, "x".repeat(20001), List.of()).andExpect(status().isBadRequest());
        String longest = "https://example.com/" + "a".repeat(2000 - "https://example.com/".length());
        submitRaw(alice, f.program, f.teamA, f.final_, "링크", List.of(), longest).andExpect(status().isOk());
        submitRaw(alice, f.program, f.teamA, f.final_, "링크", List.of(), longest + "a").andExpect(status().isBadRequest());
    }

    // ---- 잠금과 저장소: 파일은 잠금 전에 저장하고, 실패하면 남기지 않는다 -----------------------

    private long storedFileCount() throws Exception {
        try (var entries = java.nio.file.Files.list(java.nio.file.Path.of(storageLocation).toAbsolutePath())) {
            return entries.filter(java.nio.file.Files::isRegularFile).count();
        }
    }

    /** 다른 트랜잭션이 팀 행을 잠근 채로 있게 하고, release 를 부르면 풀린다. */
    private Runnable holdTeamLock(long teamId) throws Exception {
        var locked = new java.util.concurrent.CountDownLatch(1);
        var release = new java.util.concurrent.CountDownLatch(1);
        var holder = new Thread(() -> new org.springframework.transaction.support.TransactionTemplate(transactionManager).executeWithoutResult(status -> {
            teamRepository.lockById(teamId);
            locked.countDown();
            try { release.await(15, java.util.concurrent.TimeUnit.SECONDS); } catch (InterruptedException ignored) { Thread.currentThread().interrupt(); }
        }));
        holder.start();
        assertThat(locked.await(5, java.util.concurrent.TimeUnit.SECONDS)).isTrue();
        return () -> { release.countDown(); try { holder.join(5000); } catch (InterruptedException ignored) { Thread.currentThread().interrupt(); } };
    }

    @Test
    void filesAreStoredBeforeTheTeamLockIsTakenSoACopyNeverHoldsARowLock() throws Exception {
        Fixture f = fixture();
        long before = storedFileCount();
        Runnable release = holdTeamLock(f.teamA);
        var pool = java.util.concurrent.Executors.newSingleThreadExecutor();
        try {
            var pending = pool.submit(() -> submitRaw(alice, f.program, f.teamA, f.proposal, "잠금 대기", List.of(
                    new MockMultipartFile("files", "slow.bin", "application/octet-stream", new byte[]{1, 2, 3}))).andReturn().getResponse().getStatus());
            long deadline = System.currentTimeMillis() + 2500;
            while (storedFileCount() == before && System.currentTimeMillis() < deadline) Thread.sleep(25);
            // 팀 행은 아직 다른 트랜잭션이 잡고 있는데도 파일은 이미 저장소에 올라가 있다.
            assertThat(storedFileCount()).isEqualTo(before + 1);
            assertThat(pending.isDone()).isFalse();
            release.run();
            assertThat(pending.get(5, java.util.concurrent.TimeUnit.SECONDS)).isEqualTo(200);
        } finally {
            release.run();
            pool.shutdownNow();
        }
        assertThat(storedFileCount()).isEqualTo(before + 1);
        mvc.perform(get(API + "/" + f.program + "/teams/" + f.teamA + "/submissions").cookie(alice)).andExpect(jsonPath("$[0].files.length()").value(1));
    }

    @Test
    void aSubmitThatCannotGetTheTeamLockAnswers409AndLeavesNoStoredFile() throws Exception {
        Fixture f = fixture();
        long before = storedFileCount();
        Runnable release = holdTeamLock(f.teamA);
        try {
            submitRaw(alice, f.program, f.teamA, f.proposal, "기다리다 포기", List.of(new MockMultipartFile("files", "x.bin", "application/octet-stream", new byte[]{1})))
                    .andExpect(status().isConflict())
                    .andExpect(jsonPath("$.message").value("다른 저장이 진행 중입니다. 잠시 후 다시 시도해 주세요."));
        } finally {
            release.run();
        }
        assertThat(storedFileCount()).isEqualTo(before);
        assertThat(new JdbcTemplate(dataSource).queryForObject("SELECT COUNT(*) FROM team_project_submissions", Integer.class)).isZero();
        submitRaw(alice, f.program, f.teamA, f.proposal, "풀린 뒤", List.of()).andExpect(status().isOk());
    }

    @Test
    void failedSubmitsLeaveNoStoredFilesAndDeletesLeaveNoOrphans() throws Exception {
        Fixture f = fixture();
        long before = storedFileCount();
        // 파일을 저장한 뒤 잠금 안에서 거절되는 경우(없는 파일 번호), 그리고 잠금 전에 거절되는 경우(남의 팀).
        submitRaw(alice, f.program, f.teamA, f.proposal, "x", List.of(new MockMultipartFile("files", "a.bin", "application/octet-stream", new byte[]{1})))
                .andExpect(status().isOk());
        assertThat(storedFileCount()).isEqualTo(before + 1);
        mvc.perform(multipartPut(alice, f.program, f.teamA, f.proposal).file(new MockMultipartFile("files", "b.bin", "application/octet-stream", new byte[]{2}))
                .param("body", "y").param("removeFileIds", "999999")).andExpect(status().isBadRequest());
        submitRaw(carol, f.program, f.teamA, f.proposal, "침입", List.of(new MockMultipartFile("files", "c.bin", "application/octet-stream", new byte[]{3})))
                .andExpect(status().isForbidden());
        assertThat(storedFileCount()).isEqualTo(before + 1);
        // 일정·프로그램을 지우면 저장된 파일도 함께 사라진다.
        submitRaw(carol, f.program, f.teamB, f.final_, "z", List.of(new MockMultipartFile("files", "d.bin", "application/octet-stream", new byte[]{4})))
                .andExpect(status().isOk());
        assertThat(storedFileCount()).isEqualTo(before + 2);
        mvc.perform(delete(ADMIN_API + "/" + f.program + "/milestones/" + f.proposal).cookie(admin).header("Origin", ORIGIN)).andExpect(status().isNoContent());
        assertThat(storedFileCount()).isEqualTo(before + 1);
        mvc.perform(delete(ADMIN_API + "/" + f.program).cookie(admin).header("Origin", ORIGIN)).andExpect(status().isNoContent());
        assertThat(storedFileCount()).isEqualTo(before);
        // 지워진 프로그램에 늦게 도착한 제출은 404 이고 파일을 남기지 않는다.
        submitRaw(alice, f.program, f.teamA, f.proposal, "늦은 도착", List.of(new MockMultipartFile("files", "e.bin", "application/octet-stream", new byte[]{5})))
                .andExpect(status().isNotFound());
        assertThat(storedFileCount()).isEqualTo(before);
    }

    private void setOpen(long program, boolean open) throws Exception {
        mvc.perform(put(ADMIN_API + "/" + program).cookie(admin).header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON)
                .content("{\"title\":\"2026 팀프\",\"description\":\"\",\"open\":" + open + "}")).andExpect(status().isOk());
    }

    // ---- 헬퍼 ------------------------------------------------------------------------------

    private record Fixture(long program, long teamA, long teamB, long proposal, long final_, long noSubmit) {}

    /** A팀(앨리스·밥)·B팀(캐럴), 마감이 지난 제출 일정(proposal), 마감 전 제출 일정(final_), 제출 없는 일정. */
    private Fixture fixture() throws Exception {
        long program = createProgram("2026 팀프");
        long teamA = createTeam(program, "A팀");
        long teamB = createTeam(program, "B팀");
        addMember(program, teamA, "alice").andExpect(status().isCreated());
        addMember(program, teamA, "bob").andExpect(status().isCreated());
        addMember(program, teamB, "carol").andExpect(status().isCreated());
        long proposal = createMilestone(program, "개발 계획서", null, LocalDateTime.now(SEOUL).minusHours(2), true);
        long finalMilestone = createMilestone(program, "최종 결과물", LocalDateTime.now(SEOUL).minusDays(1), LocalDateTime.now(SEOUL).plusDays(3), true);
        long noSubmit = createMilestone(program, "시험 기간", null, null, false);
        return new Fixture(program, teamA, teamB, proposal, finalMilestone, noSubmit);
    }

    private long createProgram(String title) throws Exception {
        return json(mvc.perform(post(ADMIN_API).cookie(admin).header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON)
                .content("{\"title\":\"" + title + "\",\"description\":\"설명\",\"open\":true}")).andExpect(status().isCreated())).path("id").asLong();
    }

    private long createTeam(long program, String name) throws Exception {
        return json(mvc.perform(post(ADMIN_API + "/" + program + "/teams").cookie(admin).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content("{\"name\":\"" + name + "\",\"topic\":\"주제\"}")).andExpect(status().isCreated())).path("id").asLong();
    }

    private long createMilestone(long program, String title, LocalDateTime start, LocalDateTime due, boolean submittable) throws Exception {
        return createMilestone(program, title, start, due, submittable, false);
    }

    private long createMilestone(long program, String title, LocalDateTime start, LocalDateTime due, boolean submittable, boolean allDay) throws Exception {
        String body = "{\"title\":\"" + title + "\",\"description\":\"\",\"allDay\":" + allDay + ",\"submittable\":" + submittable
                + (start == null ? "" : ",\"startsAt\":\"" + start + "\"") + (due == null ? "" : ",\"dueAt\":\"" + due + "\"") + "}";
        return json(mvc.perform(post(ADMIN_API + "/" + program + "/milestones").cookie(admin).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content(body)).andExpect(status().isCreated())).path("id").asLong();
    }

    private ResultActions addMember(long program, long team, String studentId) throws Exception {
        return mvc.perform(post(ADMIN_API + "/" + program + "/teams/" + team + "/members").cookie(admin).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content("{\"studentId\":\"" + studentId + "\"}"));
    }

    private JsonNode submitWithFile(Cookie who, Fixture f, long team, long milestone, String body, String name, String type, String content) throws Exception {
        return json(submitRaw(who, f.program, team, milestone, body,
                List.of(new MockMultipartFile("files", name, type, content.getBytes(StandardCharsets.UTF_8)))).andExpect(status().isOk()));
    }

    private ResultActions submitRaw(Cookie who, long program, long team, long milestone, String body, List<MockMultipartFile> files,
                                    String... links) throws Exception {
        MockMultipartHttpServletRequestBuilder request = multipartPut(who, program, team, milestone).param("body", body);
        files.forEach(request::file);
        if (links.length > 0) request.param("links", links);
        return mvc.perform(request);
    }

    private ResultActions multipartPutRun(Cookie who, long program, long team, long milestone, String body, String extraName, String extraValue) throws Exception {
        return mvc.perform(multipartPut(who, program, team, milestone).param("body", body).param(extraName, extraValue));
    }

    private MockMultipartHttpServletRequestBuilder multipartPut(Cookie who, long program, long team, long milestone) {
        MockMultipartHttpServletRequestBuilder request = multipart(HttpMethod.PUT,
                API + "/" + program + "/teams/" + team + "/milestones/" + milestone + "/submission");
        request.header("Origin", ORIGIN);
        if (who != null) request.cookie(who);
        return request;
    }

    private JsonNode json(ResultActions actions) throws Exception {
        return json.readTree(actions.andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8));
    }

    private Cookie account(Member.Role role, String studentId, String name, String generation) {
        Member member = new Member();
        member.setStudentId(studentId);
        member.setName(name);
        member.setGeneration(generation);
        member.setEmail(studentId + "@example.com");
        member.setPassword("unused");
        member.setRole(role);
        member.setEmailVerified(true);
        members.saveAndFlush(member);
        return new Cookie("token", tokens.generateToken(studentId, member.getTokenVersion()));
    }
}
