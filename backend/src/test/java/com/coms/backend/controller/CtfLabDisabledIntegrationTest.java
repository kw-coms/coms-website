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

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * CTF_LABS_ENABLED left at its default (off): every lab route is 404 for a member. The lab tables are not even
 * created here, so any query behind these routes would fail instead of answering 404.
 */
@SpringBootTest(properties = {
        "jwt.secret=test-secret-key-with-at-least-32-chars",
        "cors.allowed-origins=https://coms.kw.ac.kr",
        "spring.datasource.url=jdbc:h2:mem:ctf-lab-off;MODE=PostgreSQL;DB_CLOSE_DELAY=-1",
        "storage.location=./build/test-uploads/ctf-lab-off"
})
@AutoConfigureMockMvc
@Transactional
class CtfLabDisabledIntegrationTest {
    private static final String ORIGIN = "https://coms.kw.ac.kr";

    @Autowired MockMvc mvc;
    @Autowired MemberRepository members;
    @Autowired JwtTokenProvider tokens;

    @Test void everyLabRouteIsNotFoundWhileLabsAreOff() throws Exception {
        Member member = new Member();
        member.setStudentId("2099300101");
        member.setName("가상 회원");
        member.setEmail("2099300101@example.invalid");
        member.setPassword("unused");
        member.setRole(Member.Role.ASSOCIATE);
        member.setEmailVerified(true);
        members.saveAndFlush(member);
        Cookie cookie = new Cookie("token", tokens.generateToken("2099300101", 0));

        mvc.perform(post("/api/ctf/labs/{labId}/instances", "sample").cookie(cookie).header("Origin", ORIGIN)).andExpect(status().isNotFound());
        mvc.perform(delete("/api/ctf/labs/{labId}/instances/{id}", "sample", "0123456789abcdef").cookie(cookie).header("Origin", ORIGIN))
                .andExpect(status().isNotFound());
        mvc.perform(get("/api/ctf/labs/authz").cookie(cookie).header("X-Lab-Id", "0123456789abcdef")).andExpect(status().isNotFound());
        mvc.perform(get("/api/ctf/labs/instances/current").cookie(cookie)).andExpect(status().isNotFound());
        // Signed out it is the same 401 as any other member route, so nothing tells that labs exist.
        mvc.perform(get("/api/ctf/labs/authz").header("X-Lab-Id", "0123456789abcdef")).andExpect(status().isUnauthorized());
        mvc.perform(get("/api/ctf/labs/instances/current")).andExpect(status().isUnauthorized());
    }
}
