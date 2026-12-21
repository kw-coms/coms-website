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
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest(properties = {
        "jwt.secret=test-secret-key-with-at-least-32-chars",
        "cors.allowed-origins=https://coms.kw.ac.kr",
        "spring.datasource.url=jdbc:h2:mem:ctf-social-test;MODE=PostgreSQL;DB_CLOSE_DELAY=-1",
        "spring.sql.init.schema-locations=classpath:db/migration/V120__club_forms.sql,classpath:db/migration/V121__external_opportunities.sql,classpath:db/migration/V136__opportunity_auto_approval.sql,classpath:db/init/attendance_code_lock.sql,classpath:db/migration/V139__ctf_solves.sql,classpath:db/migration/V141__ctf_votes_comments.sql",
        "storage.location=./build/test-uploads/ctf-social"
})
@AutoConfigureMockMvc
@Transactional
class CtfSocialIntegrationTest {
    private static final String ID = "web-sample-record";
    private static final String ORIGIN = "https://coms.kw.ac.kr";

    @Autowired MockMvc mvc;
    @Autowired MemberRepository members;
    @Autowired JwtTokenProvider tokens;
    @Autowired com.coms.backend.service.CtfService ctfService;

    // Tests roll back, so the after-commit eviction never fires; start each one from an empty list cache.
    @org.junit.jupiter.api.BeforeEach void emptyListCache() { ctfService.clearAggregateCache(); }
    @Autowired JdbcClient jdbc;
    @MockitoBean CtfCatalog catalog;

    @Test void votesNeedASolveAndTheListShowsTheMedianFromThreeVotes() throws Exception {
        stub();
        String[] ids = {"2099000101", "2099000102", "2099000103", "2099000104"};
        Cookie[] cookies = new Cookie[ids.length];
        for (int i = 0; i < ids.length; i++) cookies[i] = member(ids[i], Member.Role.USER);
        Cookie outsider = member("2099000105", Member.Role.USER);

        vote(outsider, "{\"tier\":5}").andExpect(status().isForbidden());
        mvc.perform(get("/api/ctf/challenges/{id}/vote", ID).cookie(outsider)).andExpect(status().isOk())
                .andExpect(jsonPath("$.count").value(0)).andExpect(jsonPath("$.median").doesNotExist())
                .andExpect(jsonPath("$.canVote").value(false));
        mvc.perform(get("/api/ctf/challenges/{id}/vote", ID)).andExpect(status().isUnauthorized());
        mvc.perform(put("/api/ctf/challenges/missing/vote").cookie(outsider).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content("{\"tier\":5}")).andExpect(status().isNotFound());

        for (String id : ids) solve(id);
        for (String bad : new String[]{"{\"tier\":0}", "{\"tier\":21}", "{\"tier\":31}", "{\"tier\":32}", "{\"tier\":31.9}", "{\"tier\":4.5}", "{}"}) vote(cookies[0], bad).andExpect(status().isBadRequest());
        vote(cookies[0], "{\"tier\":4}").andExpect(jsonPath("$.ownVote").value(4)).andExpect(jsonPath("$.canVote").value(true));
        vote(cookies[0], "{\"tier\":6}").andExpect(jsonPath("$.count").value(1)).andExpect(jsonPath("$.ownVote").value(6));
        vote(cookies[1], "{\"tier\":9}");
        mvc.perform(get("/api/ctf/challenges")).andExpect(jsonPath("$[0].number").value(7))
                .andExpect(jsonPath("$[0].votes").doesNotExist()).andExpect(jsonPath("$[0].votedTier").doesNotExist());
        vote(cookies[2], "{\"tier\":20}");
        mvc.perform(get("/api/ctf/challenges")).andExpect(jsonPath("$[0].votes").value(3)).andExpect(jsonPath("$[0].votedTier").value(9));
        // Even count: the two middle votes (9 and 20) round to 15.
        vote(cookies[3], "{\"tier\":20}").andExpect(jsonPath("$.count").value(4)).andExpect(jsonPath("$.median").value(15));
        mvc.perform(get("/api/ctf/challenges/{id}", ID).cookie(cookies[0])).andExpect(jsonPath("$.challenge.number").value(7))
                .andExpect(jsonPath("$.challenge.votedTier").value(15));
    }

    @Test void commentsAreForSolversAndAdminsAndOnlyTheAuthorOrAnAdminDeletes() throws Exception {
        stub();
        Cookie solver = member("2099000111", Member.Role.USER), other = member("2099000112", Member.Role.USER);
        Cookie outsider = member("2099000113", Member.Role.USER), admin = member("2099000114", Member.Role.ADMIN);
        solve("2099000111");
        solve("2099000112");

        comment(outsider, "{\"content\":\"hi\"}").andExpect(status().isForbidden());
        for (String bad : new String[]{"{\"content\":\"  \"}", "{\"content\":\"\\u3000\\u3000\"}", "{\"content\":\"a\\u0085b\"}", "{}", "{\"content\":\"a\\u0000b\"}", "{\"content\":\"" + "x".repeat(1001) + "\"}"})
            comment(solver, bad).andExpect(status().isBadRequest());
        String created = comment(solver, "{\"content\":\"  좋은 문제\\n두 줄  \"}").andExpect(status().isOk())
                .andExpect(jsonPath("$.content").value("좋은 문제\n두 줄")).andExpect(jsonPath("$.mine").value(true))
                .andExpect(jsonPath("$.name").value("가상 회원")).andReturn().getResponse().getContentAsString();
        String commentId = created.replaceAll(".*\"id\":\"(\\d+)\".*", "$1");
        comment(other, "{\"content\":\"두 번째\"}").andExpect(status().isOk());

        mvc.perform(get("/api/ctf/challenges/{id}/comments", ID).cookie(other)).andExpect(status().isOk())
                .andExpect(jsonPath("$.canView").value(true)).andExpect(jsonPath("$.canPost").value(true)).andExpect(jsonPath("$.total").value(2))
                .andExpect(jsonPath("$.comments[0].mine").value(false)).andExpect(jsonPath("$.comments[1].mine").value(true));
        mvc.perform(get("/api/ctf/challenges/{id}/comments", ID).cookie(outsider)).andExpect(status().isOk())
                .andExpect(jsonPath("$.canView").value(false)).andExpect(jsonPath("$.total").value(2))
                .andExpect(jsonPath("$.comments.length()").value(0));
        mvc.perform(get("/api/ctf/challenges/{id}/comments", ID).cookie(admin))
                .andExpect(jsonPath("$.canView").value(true)).andExpect(jsonPath("$.comments.length()").value(2));
        mvc.perform(get("/api/ctf/challenges/{id}/comments", ID)).andExpect(status().isUnauthorized());

        mvc.perform(delete("/api/ctf/challenges/{id}/comments/{c}", ID, commentId).cookie(other).header("Origin", ORIGIN)).andExpect(status().isForbidden());
        mvc.perform(delete("/api/ctf/challenges/{id}/comments/{c}", ID, "999999").cookie(other).header("Origin", ORIGIN)).andExpect(status().isNotFound());
        var elsewhere = fixture();
        when(catalog.get("web-other-record")).thenReturn(new CtfCatalog.Source("web-other-record", 8, elsewhere.title(), elsewhere.category(),
                elsewhere.difficulty(), elsewhere.tier(), elsewhere.summary(), elsewhere.briefing(), elsewhere.hint(), elsewhere.flagFormat(),
                elsewhere.artifacts(), elsewhere.answerDigest()));
        mvc.perform(delete("/api/ctf/challenges/{id}/comments/{c}", "web-other-record", commentId).cookie(admin).header("Origin", ORIGIN)).andExpect(status().isNotFound());
        mvc.perform(delete("/api/ctf/challenges/{id}/comments/{c}", ID, "abc").cookie(other).header("Origin", ORIGIN)).andExpect(status().isNotFound());
        mvc.perform(delete("/api/ctf/challenges/{id}/comments/{c}", ID, commentId).cookie(admin).header("Origin", ORIGIN)).andExpect(status().isNoContent());
        mvc.perform(get("/api/ctf/challenges/{id}/comments", ID).cookie(other)).andExpect(jsonPath("$.total").value(1));
    }

    @Test void capsRefuseNewPostsAndNeverRemoveAnotherMembersComment() throws Exception {
        stub();
        Cookie poster = member("2099000121", Member.Role.USER);
        member("2099000122", Member.Role.USER);
        solve("2099000121");
        insertComments("2099000122", 1);
        insertComments("2099000121", 19);
        comment(poster, "{\"content\":\"스무 번째\"}").andExpect(status().isOk());
        comment(poster, "{\"content\":\"스물한 번째\"}").andExpect(status().isConflict());
        assertThat(count("2099000122")).isEqualTo(1);

        // The poster is under their own cap again, so only the full challenge can refuse the next post.
        jdbc.sql("DELETE FROM ctf_comments WHERE student_id = '2099000121'").update();
        insertComments("2099000122", 499);
        assertThat(count(null)).isEqualTo(500);
        comment(poster, "{\"content\":\"가득 찬 뒤\"}").andExpect(status().isConflict());
        assertThat(count(null)).isEqualTo(500);
    }

    private org.springframework.test.web.servlet.ResultActions vote(Cookie who, String json) throws Exception {
        return mvc.perform(put("/api/ctf/challenges/{id}/vote", ID).cookie(who).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content(json));
    }

    private org.springframework.test.web.servlet.ResultActions comment(Cookie who, String json) throws Exception {
        return mvc.perform(post("/api/ctf/challenges/{id}/comments", ID).cookie(who).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content(json));
    }

    private void solve(String studentId) {
        jdbc.sql("INSERT INTO ctf_solves (student_id, challenge_id) VALUES (:s, :c)").param("s", studentId).param("c", ID).update();
    }

    private void insertComments(String studentId, int amount) {
        for (int i = 0; i < amount; i++)
            jdbc.sql("INSERT INTO ctf_comments (challenge_id, student_id, content) VALUES (:c, :s, 'seed')").param("c", ID).param("s", studentId).update();
    }

    private int count(String studentId) {
        return studentId == null ? jdbc.sql("SELECT COUNT(*) FROM ctf_comments").query(Integer.class).single()
                : jdbc.sql("SELECT COUNT(*) FROM ctf_comments WHERE student_id = :s").param("s", studentId).query(Integer.class).single();
    }

    private void stub() throws Exception {
        var source = fixture();
        when(catalog.all()).thenReturn(List.of(source));
        when(catalog.get(ID)).thenReturn(source);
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
                .digest((ID + "\nCOMS{sample_record}").getBytes(StandardCharsets.UTF_8)));
        return new CtfCatalog.Source(ID, 7, "가상 기록 찾기", "WEB", "BEGINNER", 3, "공개 기록에서 단서를 읽습니다.",
                "가상 활동 기록의 표시를 확인하세요.", "표시된 상태를 보세요.", "COMS{...}",
                List.of(new CtfArtifact("example.txt", "synthetic example")), digest);
    }
}
