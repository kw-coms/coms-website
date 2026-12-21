package com.coms.backend.controller;

import com.coms.backend.domain.Member;
import com.coms.backend.repository.MemberRepository;
import com.coms.backend.security.JwtTokenProvider;
import jakarta.servlet.http.Cookie;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.annotation.Transactional;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** CTF_LABS_ENABLED at its default (off): the challenges that live labs grade are not in the list and are 404 on every route. */
@SpringBootTest(properties = {
        "jwt.secret=test-secret-key-with-at-least-32-chars",
        "cors.allowed-origins=https://coms.kw.ac.kr",
        "spring.datasource.url=jdbc:h2:mem:ctf-lab-hidden;MODE=PostgreSQL;DB_CLOSE_DELAY=-1",
        "spring.sql.init.schema-locations=classpath:db/migration/V120__club_forms.sql,classpath:db/migration/V121__external_opportunities.sql,classpath:db/migration/V136__opportunity_auto_approval.sql,classpath:db/init/attendance_code_lock.sql,classpath:db/migration/V139__ctf_solves.sql,classpath:db/migration/V141__ctf_votes_comments.sql",
        "storage.location=./build/test-uploads/ctf-lab-hidden"
})
@AutoConfigureMockMvc
@Transactional
class CtfLabChallengesHiddenIntegrationTest {
    private static final String ORIGIN = "https://coms.kw.ac.kr";

    @Autowired MockMvc mvc;
    @Autowired MemberRepository members;
    @Autowired JwtTokenProvider tokens;
    @Autowired com.coms.backend.service.CtfService ctfService;

    // Tests roll back, so the after-commit eviction never fires; start each one from an empty list cache.
    @org.junit.jupiter.api.BeforeEach void emptyListCache() { ctfService.clearAggregateCache(); }

    @Test void labChallengesAreNotListedAndAreNotFoundWhileLabsAreOff() throws Exception {
        Member member = new Member();
        member.setStudentId("2099300103");
        member.setName("가상 회원");
        member.setEmail("2099300103@example.invalid");
        member.setPassword("unused");
        member.setRole(Member.Role.ASSOCIATE);
        member.setEmailVerified(true);
        members.saveAndFlush(member);
        Cookie cookie = new Cookie("token", tokens.generateToken("2099300103", 0));

        mvc.perform(get("/api/ctf/challenges").cookie(cookie)).andExpect(status().isOk())
                .andExpect(jsonPath("$[?(@.id == 'web-search-output')]").isEmpty())
                .andExpect(jsonPath("$[?(@.id == 'web-session')]").isEmpty())
                .andExpect(jsonPath("$[?(@.id == 'web-public-card')]").isNotEmpty());
        for (String id : new String[]{"web-search-output", "web-login-query", "web-object-ref", "web-session", "web-file-download", "web-csrf", "web-ssrf", "web-error-debug",
                "crypto-padding-oracle", "crypto-prefix-hash", "crypto-predictable-token",
                "web-jwt-claim", "web-idor-api", "web-sqli-double-decode", "web-jwt-none", "web-sourcemap", "web-cors", "web-open-redirect"}) {
            mvc.perform(get("/api/ctf/challenges/{id}", id).cookie(cookie)).andExpect(status().isNotFound());
            mvc.perform(post("/api/ctf/challenges/{id}/submissions", id).cookie(cookie).header("Origin", ORIGIN)
                    .contentType("application/json").content("{\"flag\":\"COMS{abc}\"}")).andExpect(status().isNotFound());
            mvc.perform(get("/api/ctf/challenges/{id}/solvers", id).cookie(cookie)).andExpect(status().isNotFound());
            mvc.perform(get("/api/ctf/challenges/{id}/files/{name}", id, "x.txt").cookie(cookie)).andExpect(status().isNotFound());
            mvc.perform(get("/api/ctf/challenges/{id}/vote", id).cookie(cookie)).andExpect(status().isNotFound());
            mvc.perform(put("/api/ctf/challenges/{id}/vote", id).cookie(cookie).header("Origin", ORIGIN)
                    .contentType("application/json").content("{\"tier\":3}")).andExpect(status().isNotFound());
            mvc.perform(get("/api/ctf/challenges/{id}/comments", id).cookie(cookie)).andExpect(status().isNotFound());
            mvc.perform(post("/api/ctf/challenges/{id}/comments", id).cookie(cookie).header("Origin", ORIGIN)
                    .contentType("application/json").content("{\"body\":\"hello there\"}")).andExpect(status().isNotFound());
        }
    }
}
