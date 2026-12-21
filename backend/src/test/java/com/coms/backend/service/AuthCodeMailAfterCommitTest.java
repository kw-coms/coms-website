package com.coms.backend.service;

import com.coms.backend.domain.Member;
import com.coms.backend.repository.MemberRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.core.task.SyncTaskExecutor;
import org.springframework.core.task.TaskExecutor;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.test.context.bean.override.convention.TestBean;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;

import java.nio.charset.StandardCharsets;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.reset;
import static org.mockito.Mockito.verify;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

/**
 * Password-reset and verification code mails are sent after the request's transaction commits,
 * outside it, and a failing mail server changes nothing a caller can see.
 */
@SpringBootTest(properties = {
        "jwt.secret=test-secret-key-with-at-least-32-chars",
        "cors.allowed-origins=https://coms.kw.ac.kr",
        "spring.datasource.url=jdbc:h2:mem:auth-code-mail-after-commit-test;MODE=PostgreSQL;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1"
})
@AutoConfigureMockMvc
class AuthCodeMailAfterCommitTest {

    @Autowired private MockMvc mockMvc;
    @Autowired private AuthService authService;
    @Autowired private MemberRepository memberRepository;
    @Autowired private TransactionTemplate transactionTemplate;

    @MockitoBean
    private EmailVerificationSender emailVerificationSender;

    // Run the after-commit send on the committing thread, so it has happened when the call returns.
    @TestBean(name = "mailExecutor")
    private TaskExecutor mailExecutor;

    static TaskExecutor mailExecutor() {
        return new SyncTaskExecutor();
    }

    @BeforeEach
    void setUp() {
        reset(emailVerificationSender);
        memberRepository.deleteAll();
    }

    @Test
    void registeredAndUnknownAddressesGetTheSameAnswerWhetherOrNotTheMailGoesOut() throws Exception {
        saveMember("2026400001");
        saveMember("2026400002");

        MvcResult sent = requestReset("2026400001@example.com");
        MvcResult unknown = requestReset("nobody-2026400001@example.com");
        assertSameAnswer(sent, unknown);

        // The mail server is down: the registered address used to get a 503 that no unknown one could.
        doThrow(new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "이메일 발송에 실패했습니다."))
                .when(emailVerificationSender).sendPasswordResetCode(anyString(), anyString());
        MvcResult failed = requestReset("2026400002@example.com");
        assertSameAnswer(failed, unknown);

        verify(emailVerificationSender).sendPasswordResetCode(eq("2026400001@example.com"), anyString());
        verify(emailVerificationSender).sendPasswordResetCode(eq("2026400002@example.com"), anyString());
        verify(emailVerificationSender, never()).sendPasswordResetCode(eq("nobody-2026400001@example.com"), anyString());
    }

    @Test
    void theResetMailGoesOutOnlyOnceTheCodeHasCommitted() {
        saveMember("2026400003");
        saveMember("2026400004");

        transactionTemplate.executeWithoutResult(status -> {
            authService.requestPasswordReset(null, "2026400003@example.com", "198.51.100.90");
            verify(emailVerificationSender, never()).sendPasswordResetCode(anyString(), anyString());
        });
        verify(emailVerificationSender).sendPasswordResetCode(eq("2026400003@example.com"), anyString());

        // Rolled back: no code was stored, so no mail may carry one.
        transactionTemplate.executeWithoutResult(status -> {
            authService.requestPasswordReset(null, "2026400004@example.com", "198.51.100.90");
            status.setRollbackOnly();
        });
        verify(emailVerificationSender, never()).sendPasswordResetCode(eq("2026400004@example.com"), anyString());
        assertThat(memberRepository.findByStudentId("2026400004").orElseThrow().getPasswordResetCodeHash()).isNull();
    }

    @Test
    void theVerificationMailGoesOutOnlyOnceTheCodeHasCommitted() {
        Member member = saveMember("2026400005");
        member.setEmailVerified(false);
        memberRepository.save(member);

        transactionTemplate.executeWithoutResult(status -> {
            authService.requestEmailVerification("2026400005");
            verify(emailVerificationSender, never()).sendVerificationCode(anyString(), anyString());
            status.setRollbackOnly();
        });
        verify(emailVerificationSender, never()).sendVerificationCode(anyString(), anyString());

        authService.requestEmailVerification("2026400005");
        verify(emailVerificationSender).sendVerificationCode(eq("2026400005@example.com"), anyString());
    }

    private MvcResult requestReset(String email) throws Exception {
        return mockMvc.perform(post("/api/auth/password-reset/request")
                        .header(HttpHeaders.ORIGIN, "https://coms.kw.ac.kr")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"email\":\"" + email + "\"}"))
                .andReturn();
    }

    private static void assertSameAnswer(MvcResult actual, MvcResult expected) throws Exception {
        assertThat(actual.getResponse().getStatus()).isEqualTo(HttpStatus.OK.value())
                .isEqualTo(expected.getResponse().getStatus());
        assertThat(actual.getResponse().getContentAsString(StandardCharsets.UTF_8))
                .isEqualTo(expected.getResponse().getContentAsString(StandardCharsets.UTF_8));
    }

    private Member saveMember(String studentId) {
        Member member = new Member();
        member.setStudentId(studentId);
        member.setName("홍길동");
        member.setEmail(studentId + "@example.com");
        member.setEmailVerified(true);
        member.setPassword("encoded-password");
        member.setRole(Member.Role.USER);
        return memberRepository.save(member);
    }
}
