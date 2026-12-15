package com.coms.backend.service;

import com.coms.backend.domain.BannedStudent;
import com.coms.backend.domain.Member;
import com.coms.backend.repository.BannedStudentRepository;
import com.coms.backend.repository.LoginFailureRepository;
import com.coms.backend.repository.RefreshSessionRepository;
import com.coms.backend.repository.MemberRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.web.server.ResponseStatusException;

import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.LocalDateTime;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** Exercises separate HTTP/service transactions so a rejected request cannot hide a rolled-back counter. */
@SpringBootTest(properties = {
        "jwt.secret=test-secret-key-with-at-least-32-chars",
        "cors.allowed-origins=https://coms.kw.ac.kr",
        "auth.trusted-proxy-ips=172.18.0.1",
        "spring.datasource.url=jdbc:h2:mem:auth-abuse-limit-test;MODE=PostgreSQL;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1"
})
@AutoConfigureMockMvc
class AuthAbuseLimitIntegrationTest {
    private static final String STUDENT_ID = "2026123488";

    @Autowired private MockMvc mockMvc;
    @Autowired private AuthService authService;
    @Autowired private Clock clock;
    @Autowired private MemberRepository memberRepository;
    @Autowired private LoginFailureRepository loginFailureRepository;
    @Autowired private PasswordEncoder passwordEncoder;
    @Autowired private BannedStudentRepository bannedStudentRepository;
    @Autowired private RefreshSessionService refreshSessionService;
    @Autowired private RefreshSessionRepository refreshSessionRepository;
    @Autowired private com.coms.backend.security.JwtTokenProvider jwtTokenProvider;

    @BeforeEach
    void setUp() {
        loginFailureRepository.deleteAll();
        memberRepository.deleteAll();
        Member member = new Member();
        member.setStudentId(STUDENT_ID);
        member.setName("테스트 회원");
        member.setEmail("auth-abuse-limit@example.com");
        member.setEmailVerified(true);
        member.setPassword(passwordEncoder.encode("Password1!"));
        member.setRole(Member.Role.USER);
        memberRepository.save(member);
    }

    @Test
    void wrongPasswordsPersistAndTriggerLoginLockout() throws Exception {
        for (int attempt = 0; attempt < 5; attempt++) {
            mockMvc.perform(post("/api/auth/login")
                            .header(HttpHeaders.ORIGIN, "https://coms.kw.ac.kr")
                            .header("X-Real-IP", "203.0.113.10")
                            .with(request -> { request.setRemoteAddr("172.18.0.1"); return request; })
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("{\"identifier\":\"" + STUDENT_ID + "\",\"password\":\"WrongPassword1!\"}"))
                    .andExpect(status().isUnauthorized());
        }
        assertThat(loginFailureRepository.count()).isEqualTo(5);
        mockMvc.perform(post("/api/auth/login")
                        .header(HttpHeaders.ORIGIN, "https://coms.kw.ac.kr")
                        .header("X-Real-IP", "203.0.113.10")
                        .with(request -> { request.setRemoteAddr("172.18.0.1"); return request; })
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"identifier\":\"" + STUDENT_ID + "\",\"password\":\"WrongPassword1!\"}"))
                .andExpect(status().isTooManyRequests());

        Member other = new Member();
        other.setStudentId("2026123489");
        other.setName("다른 회원");
        other.setEmail("other-auth-abuse-limit@example.com");
        other.setEmailVerified(true);
        other.setPassword(passwordEncoder.encode("Password1!"));
        other.setRole(Member.Role.USER);
        memberRepository.save(other);
        mockMvc.perform(post("/api/auth/login")
                        .header(HttpHeaders.ORIGIN, "https://coms.kw.ac.kr")
                        .header("X-Real-IP", "203.0.113.11")
                        .with(request -> { request.setRemoteAddr("172.18.0.1"); return request; })
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"identifier\":\"2026123489\",\"password\":\"Password1!\"}"))
                .andExpect(status().isOk());
    }

    @Test
    void attackerCannotLockTheOwnerOutOfABrowserTheyHaveSignedInFrom() throws Exception {
        MvcResult first = login("Password1!", "203.0.113.50", null).andExpect(status().isOk()).andReturn();
        String device = deviceCookie(first);
        assertThat(device).isNotBlank();

        // Four addresses, five wrong passwords each: the account-wide limit of twenty is reached.
        for (int address = 1; address <= 4; address++) {
            for (int attempt = 0; attempt < 5; attempt++) {
                login("WrongPassword1!", "198.51.100.7" + address, null).andExpect(status().isUnauthorized());
            }
        }

        // A browser that never signed in is held by the lock, as before.
        login("Password1!", "203.0.113.60", null).andExpect(status().isTooManyRequests());
        // The owner's browser is not, and gets a fresh device cookie.
        MvcResult owner = login("Password1!", "203.0.113.60", device).andExpect(status().isOk()).andReturn();
        String renewed = deviceCookie(owner);
        assertThat(renewed).isNotBlank();

        // "Log out everywhere" (like a password change) bumps the token version and revokes the cookie.
        authService.revokeAllSessions(STUDENT_ID);
        login("Password1!", "203.0.113.60", renewed).andExpect(status().isTooManyRequests());
        refreshSessionRepository.deleteAll();
    }

    @Test
    void anEleventhSessionRevokesTheOneUsedLongestAgo() throws Exception {
        refreshSessionRepository.deleteAll();
        List<RefreshSessionService.Result> sessions = new java.util.ArrayList<>();
        for (int i = 0; i < 10; i++) {
            sessions.add(refreshSessionService.openSession(STUDENT_ID, false));
        }
        // The first device refreshes, so the second is now the one used longest ago.
        RefreshSessionService.Result first = sessions.get(0);
        assertThat(refreshSessionService.rotate(STUDENT_ID, first.jti(), first.family(), false).outcome())
                .isEqualTo(RefreshSessionService.Outcome.ROTATED);

        RefreshSessionService.Result eleventh = refreshSessionService.openSession(STUDENT_ID, false);

        assertThat(refreshSessionRepository.existsByFamilyAndRevokedAtIsNull(sessions.get(1).family())).isFalse();
        assertThat(refreshSessionRepository.existsByFamilyAndRevokedAtIsNull(first.family())).isTrue();
        assertThat(refreshSessionRepository.existsByFamilyAndRevokedAtIsNull(eleventh.family())).isTrue();
        assertThat(refreshSessionRepository.findByStudentIdAndRevokedAtIsNullAndExpiresAtAfterOrderByIdAsc(
                STUDENT_ID, LocalDateTime.now(clock))).hasSize(10);

        // The evicted device comes back: refused with 401, not treated as a replay, and the other
        // ten sessions stay alive.
        RefreshSessionService.Result evicted = sessions.get(1);
        assertThat(refreshSessionRepository.findByJti(evicted.jti()).orElseThrow().getReplacedBy())
                .isEqualTo(RefreshSessionService.EVICTED_BY_SESSION_CAP);
        String evictedToken = jwtTokenProvider.generateRefreshToken(STUDENT_ID, false, 0, evicted.jti(), evicted.family());
        mockMvc.perform(post("/api/auth/refresh")
                        .header(HttpHeaders.ORIGIN, "https://coms.kw.ac.kr")
                        .cookie(new jakarta.servlet.http.Cookie("refreshToken", evictedToken)))
                .andExpect(status().isUnauthorized());
        assertThat(refreshSessionService.rotate(STUDENT_ID, evicted.jti(), evicted.family(), false).outcome())
                .isEqualTo(RefreshSessionService.Outcome.REJECTED);
        assertThat(refreshSessionRepository.findByStudentIdAndRevokedAtIsNullAndExpiresAtAfterOrderByIdAsc(
                STUDENT_ID, LocalDateTime.now(clock))).hasSize(10);
        refreshSessionRepository.deleteAll();
    }

    private org.springframework.test.web.servlet.ResultActions login(String password, String ip, String device)
            throws Exception {
        var request = post("/api/auth/login")
                .header(HttpHeaders.ORIGIN, "https://coms.kw.ac.kr")
                .header("X-Real-IP", ip)
                .with(r -> { r.setRemoteAddr("172.18.0.1"); return r; })
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"identifier\":\"" + STUDENT_ID + "\",\"password\":\"" + password + "\"}");
        if (device != null) {
            request.cookie(new jakarta.servlet.http.Cookie("comsDevice", device));
        }
        return mockMvc.perform(request);
    }

    private static String deviceCookie(MvcResult result) {
        return result.getResponse().getHeaders(HttpHeaders.SET_COOKIE).stream()
                .filter(cookie -> cookie.startsWith("comsDevice="))
                .map(cookie -> cookie.substring("comsDevice=".length(), cookie.indexOf(';')))
                .findFirst().orElse(null);
    }

    @Test
    void wrongPasswordResetCodePersistsAttempt() {
        Member member = memberRepository.findByStudentId(STUDENT_ID).orElseThrow();
        member.setPasswordResetCodeHash(passwordEncoder.encode("123456"));
        member.setPasswordResetExpiresAt(LocalDateTime.now(clock).plusMinutes(10));
        memberRepository.save(member);

        for (int attempt = 1; attempt <= 5; attempt++) {
            assertThatThrownBy(() -> authService.confirmPasswordReset(STUDENT_ID, member.getEmail(), "000000", "NewPassword1!", "198.51.100.7"))
                    .isInstanceOf(ResponseStatusException.class);
            assertThat(memberRepository.findByStudentId(STUDENT_ID).orElseThrow().getPasswordResetAttempts()).isEqualTo(attempt);
        }
        assertThat(memberRepository.findByStudentId(STUDENT_ID).orElseThrow().getPasswordResetCodeHash()).isNull();
    }

    @Test
    void passwordResetConfirmAnswersAlikeForUnknownAndRegisteredAddresses() throws Exception {
        Member banned = new Member();
        banned.setStudentId("2026123487");
        banned.setName("차단 회원");
        banned.setEmail("banned-reset@example.com");
        banned.setPassword(passwordEncoder.encode("Password1!"));
        banned.setRole(Member.Role.USER);
        banned.setPasswordResetCodeHash(passwordEncoder.encode("123456"));
        banned.setPasswordResetExpiresAt(LocalDateTime.now(clock).plusMinutes(10));
        memberRepository.save(banned);
        bannedStudentRepository.save(new BannedStudent("2026123487", null));
        try {
            MvcResult unknown = confirmPasswordReset("nobody-reset@example.com", "000000");
            MvcResult registeredWithoutCode = confirmPasswordReset("auth-abuse-limit@example.com", "000000");
            MvcResult bannedWithWrongCode = confirmPasswordReset("banned-reset@example.com", "000000");

            assertThat(unknown.getResponse().getStatus()).isEqualTo(400);
            assertThat(unknown.getResponse().getContentAsString(StandardCharsets.UTF_8))
                    .contains(AuthService.PASSWORD_RESET_REJECTED_MESSAGE);
            for (MvcResult registered : List.of(registeredWithoutCode, bannedWithWrongCode)) {
                assertThat(registered.getResponse().getStatus()).isEqualTo(unknown.getResponse().getStatus());
                assertThat(registered.getResponse().getContentAsByteArray()).isEqualTo(unknown.getResponse().getContentAsByteArray());
            }
        } finally {
            bannedStudentRepository.deleteAll();
        }
    }

    @Test
    void expiredPasswordResetCodeGetsTheSameAnswerAndIsCleared() throws Exception {
        Member member = memberRepository.findByStudentId(STUDENT_ID).orElseThrow();
        member.setPasswordResetCodeHash(passwordEncoder.encode("123456"));
        member.setPasswordResetExpiresAt(LocalDateTime.now(clock).minusMinutes(1));
        memberRepository.save(member);

        MvcResult unknown = confirmPasswordReset("nobody-reset@example.com", "123456");
        // The right code, one minute too late.
        MvcResult expired = confirmPasswordReset(member.getEmail(), "123456");

        assertThat(expired.getResponse().getStatus()).isEqualTo(400);
        assertThat(expired.getResponse().getContentAsByteArray()).isEqualTo(unknown.getResponse().getContentAsByteArray());
        Member after = memberRepository.findByStudentId(STUDENT_ID).orElseThrow();
        assertThat(after.getPasswordResetCodeHash()).isNull();
        assertThat(after.getPasswordResetExpiresAt()).isNull();
    }

    @Test
    void bannedAccountWithTheRightResetCodeIsRefusedAndKeepsItsPasswordAndSessions() {
        Member member = memberRepository.findByStudentId(STUDENT_ID).orElseThrow();
        member.setPasswordResetCodeHash(passwordEncoder.encode("123456"));
        member.setPasswordResetExpiresAt(LocalDateTime.now(clock).plusMinutes(10));
        memberRepository.save(member);
        Member before = memberRepository.findByStudentId(STUDENT_ID).orElseThrow();
        String family = refreshSessionService.openSession(STUDENT_ID, false).family();
        bannedStudentRepository.save(new BannedStudent(STUDENT_ID, null));
        try {
            assertThatThrownBy(() -> authService.confirmPasswordReset(null, before.getEmail(), "123456", "NewPassword1!", "198.51.100.8"))
                    .isInstanceOfSatisfying(ResponseStatusException.class,
                            ex -> assertThat(ex.getStatusCode().value()).isEqualTo(403));

            Member after = memberRepository.findByStudentId(STUDENT_ID).orElseThrow();
            assertThat(after.getPassword()).isEqualTo(before.getPassword());
            assertThat(after.getTokenVersion()).isEqualTo(before.getTokenVersion());
            assertThat(refreshSessionRepository.existsByFamilyAndRevokedAtIsNull(family)).isTrue();
        } finally {
            bannedStudentRepository.deleteAll();
            refreshSessionRepository.deleteAll();
        }
    }

    private MvcResult confirmPasswordReset(String email, String code) throws Exception {
        return mockMvc.perform(post("/api/auth/password-reset/confirm")
                        .header(HttpHeaders.ORIGIN, "https://coms.kw.ac.kr")
                        .header("X-Real-IP", "203.0.113.20")
                        .with(request -> { request.setRemoteAddr("172.18.0.1"); return request; })
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"email\":\"" + email + "\",\"code\":\"" + code + "\",\"newPassword\":\"NewPassword1!\"}"))
                .andReturn();
    }

    @Test
    void wrongEmailVerificationCodePersistsAttempt() {
        Member member = memberRepository.findByStudentId(STUDENT_ID).orElseThrow();
        member.setEmailVerified(false);
        member.setEmailVerificationCodeHash(passwordEncoder.encode("123456"));
        member.setEmailVerificationExpiresAt(LocalDateTime.now(clock).plusMinutes(10));
        memberRepository.save(member);

        for (int attempt = 1; attempt <= 5; attempt++) {
            assertThatThrownBy(() -> authService.confirmEmailVerification(STUDENT_ID, "000000"))
                    .isInstanceOf(ResponseStatusException.class);
            assertThat(memberRepository.findByStudentId(STUDENT_ID).orElseThrow().getEmailVerificationAttempts()).isEqualTo(attempt);
        }
        assertThat(memberRepository.findByStudentId(STUDENT_ID).orElseThrow().getEmailVerificationCodeHash()).isNull();
    }
}
