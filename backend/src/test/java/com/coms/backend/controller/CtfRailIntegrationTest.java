package com.coms.backend.controller;

import com.coms.backend.domain.Member;
import com.coms.backend.dto.CtfDto.CtfArtifact;
import com.coms.backend.repository.MemberRepository;
import com.coms.backend.security.JwtTokenProvider;
import com.coms.backend.service.CtfCatalog;
import jakarta.servlet.http.Cookie;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;

import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest(properties = {
        "jwt.secret=test-secret-key-with-at-least-32-chars",
        "cors.allowed-origins=https://coms.kw.ac.kr",
        "spring.datasource.url=jdbc:h2:mem:ctf-rail-test;MODE=PostgreSQL;DB_CLOSE_DELAY=-1",
        "spring.sql.init.schema-locations=classpath:db/migration/V120__club_forms.sql,classpath:db/migration/V121__external_opportunities.sql,classpath:db/migration/V136__opportunity_auto_approval.sql,classpath:db/init/attendance_code_lock.sql,classpath:db/migration/V139__ctf_solves.sql,classpath:db/migration/V141__ctf_votes_comments.sql",
        "storage.location=./build/test-uploads/ctf-rail"
})
@AutoConfigureMockMvc
@Transactional
class CtfRailIntegrationTest {
    private static final String ID = "web-rail-record";

    @Autowired MockMvc mvc;
    @Autowired MemberRepository members;
    @Autowired JwtTokenProvider tokens;
    @Autowired JdbcClient jdbc;
    @MockitoBean CtfCatalog catalog;

    @Test void guestsGetNoNamesAndAChallengeWithoutSolvesHasNoFirstBlood() throws Exception {
        stub(false);
        Cookie reader = member("2099000201", "읽는 회원");
        mvc.perform(get("/api/ctf/challenges/{id}", ID)).andExpect(status().isUnauthorized());
        mvc.perform(get("/api/ctf/challenges/{id}/solvers", ID)).andExpect(status().isUnauthorized());
        mvc.perform(get("/api/ctf/challenges/{id}", ID).cookie(reader)).andExpect(status().isOk())
                .andExpect(jsonPath("$.firstBlood").doesNotExist())
                .andExpect(jsonPath("$.recentSolvers.length()").value(0))
                .andExpect(jsonPath("$.author").value("COM's 운영진"))
                .andExpect(jsonPath("$.source").doesNotExist());
    }

    @Test void membersSeeFirstBloodAndTheFiveNewestSolversAndOnlySolversGetTheExplanation() throws Exception {
        stub(true);
        Cookie[] cookies = new Cookie[7];
        for (int i = 0; i < 7; i++) cookies[i] = member("209900021" + i, "회원" + i);
        Cookie outsider = member("2099000220", "안 푼 회원");
        for (int i = 0; i < 7; i++) jdbc.sql("INSERT INTO ctf_solves (student_id, challenge_id) VALUES (:s, :c)").param("s", "209900021" + i).param("c", ID).update();

        mvc.perform(get("/api/ctf/challenges/{id}", ID).cookie(outsider)).andExpect(status().isOk())
                .andExpect(jsonPath("$.firstBlood.name").value("회원0"))
                .andExpect(jsonPath("$.recentSolvers.length()").value(5))
                .andExpect(jsonPath("$.recentSolvers[0].name").value("회원6"))
                .andExpect(jsonPath("$.recentSolvers[4].name").value("회원2"))
                .andExpect(jsonPath("$.author").value("출제자"))
                .andExpect(jsonPath("$.source").value("사내 연습"))
                .andExpect(jsonPath("$.sourceUrl").value("https://example.invalid/source"))
                .andExpect(jsonPath("$.publishedAt").value("2026-01-02"))
                .andExpect(jsonPath("$.explanation").doesNotExist());
        mvc.perform(get("/api/ctf/challenges/{id}", ID).cookie(cookies[3])).andExpect(jsonPath("$.explanation").value("풀이 설명"));
    }

    @Test void solversCarryTheProfileIdAndGenerationThatLetANameOpenTheProfile() throws Exception {
        stub(false);
        Cookie reader = member("2099000230", "읽는 회원");
        Member stored = member("2099000231", "기수 있음", "60");
        Member derived = member("2099000232", "기수 모름", null);
        Member staff = member("staff-ctf-1", "운영진", null);
        for (Member solver : List.of(stored, derived, staff))
            jdbc.sql("INSERT INTO ctf_solves (student_id, challenge_id) VALUES (:s, :c)").param("s", solver.getStudentId()).param("c", ID).update();

        mvc.perform(get("/api/ctf/challenges/{id}/solvers", ID).cookie(reader)).andExpect(status().isOk())
                .andExpect(jsonPath("$[0].profileId").value(org.hamcrest.Matchers.matchesPattern(com.coms.backend.domain.ProfileIds.PATTERN))).andExpect(jsonPath("$[0].studentId").doesNotExist()).andExpect(jsonPath("$[0].generation").value("60"))
                // a stored generation wins; without one the student id's admission year gives it, like the community names
                .andExpect(jsonPath("$[1].generation").value("133"))
                // no stored generation and no admission year in the id: no generation field value, so the name stands alone
                .andExpect(jsonPath("$[2].profileId").isNotEmpty()).andExpect(jsonPath("$[2].generation").doesNotExist());
        mvc.perform(get("/api/ctf/challenges/{id}", ID).cookie(reader)).andExpect(status().isOk())
                .andExpect(jsonPath("$.firstBlood.profileId").value(org.hamcrest.Matchers.matchesPattern(com.coms.backend.domain.ProfileIds.PATTERN)))
                .andExpect(jsonPath("$.recentSolvers[0].profileId").isNotEmpty());
    }

    private void stub(boolean credited) {
        var source = new CtfCatalog.Source(ID, 3, "가상 기록", "WEB", "BEGINNER", 3, "요약", "설명", "힌트", "COMS{...}",
                List.of(new CtfArtifact("a.txt", "x")), "0".repeat(64), List.of(),
                credited ? "출제자" : null, credited ? "사내 연습" : null, credited ? "https://example.invalid/source" : null,
                credited ? "2026-01-02" : null, credited ? "풀이 설명" : null);
        when(catalog.all()).thenReturn(List.of(source));
        when(catalog.get(ID)).thenReturn(source);
    }

    private Cookie member(String studentId, String name) {
        return cookieFor(member(studentId, name, null));
    }

    private Cookie cookieFor(Member member) {
        return new Cookie("token", tokens.generateToken(member.getStudentId(), 0));
    }

    private Member member(String studentId, String name, String generation) {
        Member member = new Member();
        member.setGeneration(generation);
        member.setStudentId(studentId);
        member.setName(name);
        member.setEmail(studentId + "@example.invalid");
        member.setPassword("unused");
        member.setRole(Member.Role.USER);
        member.setEmailVerified(true);
        return members.saveAndFlush(member);
    }
}
