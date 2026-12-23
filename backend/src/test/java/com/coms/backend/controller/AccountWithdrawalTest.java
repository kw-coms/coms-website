package com.coms.backend.controller;

import com.coms.backend.domain.Member;
import com.coms.backend.repository.MemberRepository;
import com.coms.backend.security.JwtTokenProvider;
import jakarta.servlet.http.Cookie;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.transaction.annotation.Transactional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.containsString;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** Leaving the club (DELETE /api/auth/me) is confirmed with the member's current password. */
@SpringBootTest(properties = {
        "jwt.secret=test-secret-key-with-at-least-32-chars",
        "cors.allowed-origins=https://coms.kw.ac.kr",
        "spring.datasource.url=jdbc:h2:mem:account-withdrawal-test;MODE=PostgreSQL;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1"
})
@AutoConfigureMockMvc
@Transactional
class AccountWithdrawalTest {
    private static final String ORIGIN = "https://coms.kw.ac.kr";
    private static final String PASSWORD = "Current!234";

    @Autowired MockMvc mockMvc;
    @Autowired MemberRepository memberRepository;
    @Autowired JwtTokenProvider tokenProvider;
    @Autowired PasswordEncoder passwordEncoder;

    @Test
    void correctPasswordDeletesTheAccountAndClearsTheCookies() throws Exception {
        Cookie session = account("2026123401", Member.Role.USER);

        mockMvc.perform(withdraw(session).content("{\"currentPassword\":\"" + PASSWORD + "\"}"))
                .andExpect(status().isNoContent())
                .andExpect(header().stringValues("Set-Cookie", org.hamcrest.Matchers.hasItems(
                        containsString("token=;"), containsString("refreshToken=;"), containsString("snowdrop_session=;"))));
        assertThat(memberRepository.findByStudentId("2026123401")).isEmpty();
    }

    @Test
    void wrongPasswordDeletesNothingAndKeepsTheSession() throws Exception {
        Cookie session = account("2026123402", Member.Role.USER);

        mockMvc.perform(withdraw(session).content("{\"currentPassword\":\"Wrong!2345\"}"))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.message").value("현재 비밀번호가 올바르지 않습니다."))
                .andExpect(header().doesNotExist("Set-Cookie"));
        assertThat(memberRepository.findByStudentId("2026123402")).isPresent();
        mockMvc.perform(get("/api/auth/me").cookie(session)).andExpect(status().isOk());
    }

    @Test
    void missingPasswordDeletesNothing() throws Exception {
        Cookie session = account("2026123403", Member.Role.USER);

        // The old bodyless call, an empty body, and a blank password all fail.
        mockMvc.perform(delete("/api/auth/me").header("Origin", ORIGIN).cookie(session))
                .andExpect(status().isBadRequest());
        mockMvc.perform(withdraw(session).content("{}")).andExpect(status().isBadRequest());
        mockMvc.perform(withdraw(session).content("{\"currentPassword\":\"  \"}")).andExpect(status().isBadRequest());
        assertThat(memberRepository.findByStudentId("2026123403")).isPresent();
        mockMvc.perform(get("/api/auth/me").cookie(session)).andExpect(status().isOk());
    }

    @Test
    void repeatedWrongPasswordsAreRateLimitedEvenForTheRightOne() throws Exception {
        Cookie session = account("2026123404", Member.Role.USER);

        for (int attempt = 0; attempt < 20; attempt++) {
            mockMvc.perform(withdraw(session).content("{\"currentPassword\":\"Wrong!2345\"}"));
        }
        mockMvc.perform(withdraw(session).content("{\"currentPassword\":\"" + PASSWORD + "\"}"))
                .andExpect(status().isTooManyRequests());
        assertThat(memberRepository.findByStudentId("2026123404")).isPresent();
    }

    @Test
    void theLastAdminIsStillRefusedEvenWithTheRightPassword() throws Exception {
        memberRepository.findAll().stream().filter(m -> m.getRole() == Member.Role.ADMIN).forEach(memberRepository::delete);
        memberRepository.flush();
        Cookie session = account("2026123405", Member.Role.ADMIN);

        mockMvc.perform(withdraw(session).content("{\"currentPassword\":\"" + PASSWORD + "\"}"))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.message").value("마지막 관리자는 탈퇴할 수 없습니다."));
        assertThat(memberRepository.findByStudentId("2026123405")).isPresent();
    }

    private MockHttpServletRequestBuilder withdraw(Cookie session) {
        return delete("/api/auth/me").header("Origin", ORIGIN).cookie(session).contentType(MediaType.APPLICATION_JSON);
    }

    private Cookie account(String studentId, Member.Role role) {
        Member member = new Member();
        member.setStudentId(studentId);
        member.setName("테스트회원");
        member.setEmail(studentId + "@example.com");
        member.setPassword(passwordEncoder.encode(PASSWORD));
        member.setEmailVerified(true);
        member.setRole(role);
        memberRepository.saveAndFlush(member);
        return new Cookie("token", tokenProvider.generateToken(studentId, member.getTokenVersion()));
    }
}
