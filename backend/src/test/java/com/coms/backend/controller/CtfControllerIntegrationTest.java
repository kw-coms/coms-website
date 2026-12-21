package com.coms.backend.controller;

import com.coms.backend.domain.Member;
import com.coms.backend.dto.CtfDto.CtfArtifact;
import com.coms.backend.dto.CtfDto.CtfAttachment;
import com.coms.backend.repository.MemberRepository;
import com.coms.backend.security.JwtTokenProvider;
import com.coms.backend.service.CtfCatalog;
import jakarta.servlet.http.Cookie;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.annotation.Propagation;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.HexFormat;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.not;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest(properties = {
        "jwt.secret=test-secret-key-with-at-least-32-chars",
        "cors.allowed-origins=https://coms.kw.ac.kr",
        "spring.datasource.url=jdbc:h2:mem:ctf-api-test;MODE=PostgreSQL;DB_CLOSE_DELAY=-1",
        "spring.sql.init.schema-locations=classpath:db/migration/V120__club_forms.sql,classpath:db/migration/V121__external_opportunities.sql,classpath:db/migration/V136__opportunity_auto_approval.sql,classpath:db/init/attendance_code_lock.sql,classpath:db/migration/V139__ctf_solves.sql,classpath:db/migration/V141__ctf_votes_comments.sql",
        "storage.location=./build/test-uploads/ctf-api"
})
@AutoConfigureMockMvc
@Transactional
class CtfControllerIntegrationTest {
    private static final String ID = "web-sample-record";
    private static final String FLAG = "COMS{sample_record}";
    private static final String ORIGIN = "https://coms.kw.ac.kr";

    @Autowired MockMvc mvc;
    @Autowired MemberRepository members;
    @Autowired JwtTokenProvider tokens;
    @Autowired JdbcClient jdbc;
    @Autowired com.coms.backend.service.CtfService ctfService;

    // Tests roll back, so the after-commit eviction never fires; start each one from an empty list cache.
    @org.junit.jupiter.api.BeforeEach void emptyListCache() { ctfService.clearAggregateCache(); }
    @MockitoBean CtfCatalog catalog;

    @Test void publicListAndPrivateDetailNeverExposeAnswer() throws Exception {
        var source = fixture();
        when(catalog.all()).thenReturn(List.of(source));
        when(catalog.get(ID)).thenReturn(source);

        mvc.perform(get("/api/ctf/challenges"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].id").value(ID))
                .andExpect(jsonPath("$[0].points").value(100))
                .andExpect(jsonPath("$[0].solvedCount").value(0))
                .andExpect(jsonPath("$[0].tier").value(3))
                .andExpect(content().string(not(containsString("answerDigest"))));
        mvc.perform(get("/api/ctf/challenges/{id}/solvers", ID)).andExpect(status().isUnauthorized());
        mvc.perform(get("/api/ctf/challenges/{id}", ID)).andExpect(status().isUnauthorized());
        mvc.perform(get("/api/ctf/progress")).andExpect(status().isUnauthorized());
        mvc.perform(post("/api/ctf/challenges/{id}/submissions", ID).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content("{\"flag\":\"COMS{guess}\"}"))
                .andExpect(status().isUnauthorized());

        Cookie member = member("2099000031", Member.Role.ASSOCIATE);
        mvc.perform(get("/api/ctf/challenges/{id}", ID).cookie(member))
                .andExpect(status().isOk())
                .andExpect(header().string("Cache-Control", containsString("private")))
                .andExpect(header().string("Cache-Control", containsString("no-store")))
                .andExpect(jsonPath("$.artifacts[0].content").value("synthetic example"))
                .andExpect(content().string(not(containsString("answerDigest"))))
                .andExpect(content().string(not(containsString(FLAG))));
        mvc.perform(get("/api/ctf/challenges/missing").cookie(member)).andExpect(status().isNotFound());
    }

    @Test void attachmentDownloadIsMemberOnlyExactMatchAndNeverInline() throws Exception {
        var source = fixture();
        byte[] expected = java.nio.file.Files.readAllBytes(java.nio.file.Path.of("src/test/resources/ctf/files/web-sample-record/sample.bin"));
        var listed = new CtfCatalog.Source(ID, 1, source.title(), source.category(), source.difficulty(), source.tier(), source.summary(),
                source.briefing(), source.hint(), source.flagFormat(), source.artifacts(), source.answerDigest(),
                List.of(new CtfAttachment("sample.bin", expected.length, HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(expected)))));
        when(catalog.get(ID)).thenReturn(listed);
        when(catalog.get("web-other-record")).thenReturn(new CtfCatalog.Source("web-other-record", 2, "다른 문제", "WEB", "BEGINNER", 3, "요약", "설명", "힌트", "COMS{...}",
                source.artifacts(), source.answerDigest(), List.of(new CtfAttachment("other.bin", 5, "0".repeat(64)))));

        mvc.perform(get("/api/ctf/challenges/{id}/files/{name}", ID, "sample.bin")).andExpect(status().isUnauthorized());
        Cookie member = member("2099000051", Member.Role.ASSOCIATE);
        var result = mvc.perform(get("/api/ctf/challenges/{id}/files/{name}", ID, "sample.bin").cookie(member))
                .andExpect(status().isOk())
                .andExpect(header().string("Content-Type", "application/octet-stream"))
                .andExpect(header().string("Content-Disposition", containsString("attachment;")))
                .andExpect(header().string("Content-Disposition", containsString("filename*=UTF-8''sample.bin")))
                .andExpect(header().string("X-Content-Type-Options", "nosniff"))
                .andExpect(header().string("Content-Security-Policy", "sandbox; default-src 'none'; frame-ancestors 'none'"))
                .andExpect(header().string("Cache-Control", "no-store, private"))
                .andReturn().getResponse().getContentAsByteArray();
        assertThat(HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(result)))
                .isEqualTo(listed.attachments().get(0).sha256());
        // Other routes keep the page policy.
        mvc.perform(get("/api/ctf/challenges/{id}", ID).cookie(member))
                .andExpect(header().string("Content-Security-Policy", containsString("script-src 'self'")));
        mvc.perform(get("/api/ctf/challenges/{id}", ID).cookie(member))
                .andExpect(jsonPath("$.attachments[0].name").value("sample.bin"))
                .andExpect(jsonPath("$.attachments[0].sha256").value(listed.attachments().get(0).sha256()));

        // Only a name in this challenge's own list resolves: traversal, encoded traversal and another challenge's file all miss.
        for (String name : List.of("missing.bin", "other.bin", "..", "%2e%2e", "..%2f..%2fapplication.properties", "sample.bin%00", "sample.bin%2f..%2fsample.bin", "SAMPLE.BIN", "sample.bin/"))
            mvc.perform(get("/api/ctf/challenges/" + ID + "/files/" + name).cookie(member)).andExpect(result2 -> assertThat(result2.getResponse().getStatus()).as(name).isIn(400, 404));
        mvc.perform(get("/api/ctf/challenges/{id}/files/{name}", ID, "other.bin").cookie(member)).andExpect(status().isNotFound());
        mvc.perform(get("/api/ctf/challenges/{id}/files/{name}", "missing", "sample.bin").cookie(member)).andExpect(status().isNotFound());
    }

    /** The server-only digest file is absent: the challenge is listed, a submission is answered "preparing", and nothing is recorded. */
    @Test void challengeWithoutDigestAnswersPreparingAndRecordsNothing() throws Exception {
        var fixture = fixture();
        var source = new CtfCatalog.Source(fixture.id(), fixture.number(), fixture.title(), fixture.category(), fixture.difficulty(), fixture.tier(),
                fixture.summary(), fixture.briefing(), fixture.hint(), fixture.flagFormat(), fixture.artifacts(), null);
        when(catalog.all()).thenReturn(List.of(source));
        when(catalog.get(ID)).thenReturn(source);
        Cookie account = member("2099000041", Member.Role.USER);
        mvc.perform(get("/api/ctf/challenges")).andExpect(status().isOk()).andExpect(jsonPath("$[0].id").value(ID));
        mvc.perform(post("/api/ctf/challenges/{id}/submissions", ID).cookie(account)
                .header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON).content("{\"flag\":\"" + FLAG + "\"}"))
                .andExpect(status().isServiceUnavailable())
                .andExpect(content().string(containsString("채점을 준비")))
                .andExpect(content().string(not(containsString(FLAG))));
        mvc.perform(get("/api/ctf/progress").cookie(account)).andExpect(jsonPath("$.solvedIds").isEmpty());
    }

    @Test void memberSolveIsAccountScopedAndRetriesAreIdempotent() throws Exception {
        var source = fixture();
        when(catalog.all()).thenReturn(List.of(source));
        when(catalog.get(ID)).thenReturn(source);
        Cookie first = member("2099000032", Member.Role.USER);
        Cookie other = member("2099000033", Member.Role.USER);
        // Cached before the solve: the solve itself must clear it.
        mvc.perform(get("/api/ctf/challenges")).andExpect(jsonPath("$[0].solvedCount").value(0));
        mvc.perform(post("/api/ctf/challenges/{id}/submissions", ID).cookie(first)
                .contentType(MediaType.APPLICATION_JSON).content("{\"flag\":\"COMS{guess}\"}"))
                .andExpect(status().isForbidden());
        mvc.perform(post("/api/ctf/challenges/{id}/submissions", ID).cookie(first)
                .header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON)
                .content("{\"flag\":\"COMS{guess}\"}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.correct").value(false));
        for (int attempt = 0; attempt < 2; attempt++) {
            mvc.perform(post("/api/ctf/challenges/{id}/submissions", ID).cookie(first)
                    .header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON)
                    .content("{\"flag\":\"  " + FLAG + "  \"}"))
                    .andExpect(status().isOk()).andExpect(jsonPath("$.correct").value(true))
                    .andExpect(jsonPath("$.firstSolve").value(attempt == 0));
        }
        mvc.perform(get("/api/ctf/progress").cookie(first))
                .andExpect(status().isOk()).andExpect(jsonPath("$.solvedIds[0]").value(ID));
        mvc.perform(get("/api/ctf/progress").cookie(other))
                .andExpect(status().isOk()).andExpect(jsonPath("$.solvedIds").isEmpty());
        mvc.perform(get("/api/ctf/challenges"))
                .andExpect(status().isOk()).andExpect(jsonPath("$[0].solvedCount").value(1));
        // Signed-in members see who solved it by name and the profile id and generation that open the profile,
        // never the student id. The public list stays free of any member.
        mvc.perform(get("/api/ctf/challenges")).andExpect(content().string(not(containsString("2099000032"))));
        mvc.perform(get("/api/ctf/challenges/{id}/solvers", ID).cookie(other))
                .andExpect(status().isOk())
                .andExpect(header().string("Cache-Control", containsString("no-store")))
                .andExpect(jsonPath("$.length()").value(1))
                .andExpect(jsonPath("$[0].name").value("가상 회원"))
                .andExpect(jsonPath("$[0].solvedAt").isNotEmpty())
                .andExpect(jsonPath("$[0].profileId").isNotEmpty()).andExpect(jsonPath("$[0].studentId").doesNotExist())
                .andExpect(content().string(not(containsString("2099000032"))));
        mvc.perform(get("/api/ctf/challenges/missing/solvers").cookie(other)).andExpect(status().isNotFound());
        assertThat(jdbc.sql("SELECT COUNT(*) FROM ctf_solves WHERE student_id = :id")
                .param("id", "2099000032").query(Integer.class).single()).isEqualTo(1);
        members.delete(members.findByStudentId("2099000032").orElseThrow());
        members.flush();
        assertThat(jdbc.sql("SELECT COUNT(*) FROM ctf_solves WHERE student_id = :id")
                .param("id", "2099000032").query(Integer.class).single()).isZero();
    }

    @Test
    @Transactional(propagation = Propagation.NOT_SUPPORTED)
    void concurrentCorrectSubmissionsRecordOneFirstSolve() throws Exception {
        var source = fixture();
        when(catalog.get(ID)).thenReturn(source);
        String studentId = "2099000034";
        Cookie account = member(studentId, Member.Role.USER);
        var go = new CountDownLatch(1);
        try (var executor = Executors.newFixedThreadPool(2)) {
            var requests = List.of(1, 2).stream().map(ignored -> executor.submit(() -> {
                go.await();
                var result = mvc.perform(post("/api/ctf/challenges/{id}/submissions", ID).cookie(account)
                        .header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"flag\":\"" + FLAG + "\"}"))
                        .andExpect(status().isOk()).andReturn();
                return result.getResponse().getContentAsString();
            })).toList();
            go.countDown();
            var results = List.of(requests.get(0).get(20, TimeUnit.SECONDS), requests.get(1).get(20, TimeUnit.SECONDS));
            assertThat(results).allMatch(body -> body.contains("\"correct\":true"));
            assertThat(results.stream().filter(body -> body.contains("\"firstSolve\":true"))).hasSize(1);
        } finally {
            members.delete(members.findByStudentId(studentId).orElseThrow());
        }
    }

    @Test void rateLimitsRepeatedGuessesForOneMember() throws Exception {
        var source = fixture();
        when(catalog.get(ID)).thenReturn(source);
        Cookie account = member("2099000035", Member.Role.USER);
        for (int attempt = 0; attempt < 12; attempt++) {
            mvc.perform(post("/api/ctf/challenges/{id}/submissions", ID).cookie(account)
                    .header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON)
                    .content("{\"flag\":\"COMS{wrong}\"}"))
                    .andExpect(status().isOk()).andExpect(jsonPath("$.correct").value(false));
        }
        mvc.perform(post("/api/ctf/challenges/{id}/submissions", ID).cookie(account)
                .header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON)
                .content("{\"flag\":\"COMS{wrong}\"}"))
                .andExpect(status().isTooManyRequests()).andExpect(header().string("Retry-After", "60"));
        // An unknown challenge is a 404 even while the quota is spent: it is checked first.
        mvc.perform(post("/api/ctf/challenges/{id}/submissions", "missing").cookie(account)
                .header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON)
                .content("{\"flag\":\"COMS{wrong}\"}"))
                .andExpect(status().isNotFound());
    }

    private Cookie member(String studentId, Member.Role role) {
        Member member = new Member();
        member.setStudentId(studentId);
        member.setName("가상 회원");
        member.setEmail(studentId + "@example.invalid");
        member.setPassword("unused");
        member.setRole(role);
        member.setEmailVerified(true);
        members.saveAndFlush(member);
        return new Cookie("token", tokens.generateToken(studentId, 0));
    }

    private CtfCatalog.Source fixture() throws Exception {
        String digest = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256")
                .digest((ID + "\n" + FLAG).getBytes(StandardCharsets.UTF_8)));
        return new CtfCatalog.Source(ID, 1, "가상 기록 찾기", "WEB", "BEGINNER", 3, "공개 기록에서 단서를 읽습니다.",
                "가상 활동 기록의 표시를 확인하세요.", "표시된 상태를 보세요.", "COMS{...}",
                List.of(new CtfArtifact("example.txt", "synthetic example")), digest);
    }
}
