package com.coms.backend.service;

import com.coms.backend.domain.Member;
import com.coms.backend.repository.MemberRepository;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.core.task.SyncTaskExecutor;
import org.springframework.core.task.TaskExecutor;
import org.springframework.http.HttpStatus;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.bean.override.convention.TestBean;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;

import java.time.LocalDateTime;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;

/**
 * Code requests and confirms lock the member on their first read. They used to read it unlocked
 * and lock it afterwards, so a request that waited on another one went on with what it had read
 * before: with the version column that surfaced as a 409.
 */
@SpringBootTest(properties = {
        "jwt.secret=test-secret-key-with-at-least-32-chars",
        "spring.datasource.url=jdbc:h2:mem:member-verification-lock-test;MODE=PostgreSQL;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1",
        "mail.enabled=false"
})
class MemberVerificationLockTest {

    @Autowired
    private AuthService authService;

    @Autowired
    private MemberRepository memberRepository;

    @Autowired
    private PasswordEncoder passwordEncoder;

    @Autowired
    private TransactionTemplate transactionTemplate;

    @MockitoBean
    private EmailVerificationSender emailVerificationSender;

    // The reset mail goes out after commit on the mail executor; run it on the committing thread.
    @TestBean(name = "mailExecutor")
    private TaskExecutor mailExecutor;

    static TaskExecutor mailExecutor() {
        return new SyncTaskExecutor();
    }

    private final ExecutorService pool = Executors.newFixedThreadPool(2);

    @BeforeEach
    void setUp() {
        memberRepository.deleteAll();
    }

    @AfterEach
    void tearDown() {
        pool.shutdownNow();
        memberRepository.deleteAll();
    }

    @Test
    void aSecondResetRequestForTheSameAccountAnswersLikeAnyOtherAndSendsNothing() throws Exception {
        Member member = saveMember("2026100101");

        // The first request keeps its transaction, and the member row, open for a while.
        Throwable second = race(
                () -> authService.requestPasswordReset("2026100101", member.getEmail(), "203.0.113.1"),
                () -> authService.requestPasswordReset("2026100101", member.getEmail(), "203.0.113.2"));

        // Not a 409: an account that does not exist always gets a plain 200 here.
        assertThat(second).isNull();
        verify(emailVerificationSender, times(1)).sendPasswordResetCode(eq(member.getEmail()), anyString());
    }

    @Test
    void confirmsThatWaitOnEachOtherBothCountTheirWrongCode() throws Exception {
        Member member = saveMember("2026100102");
        member.setEmailVerified(false);
        member.setEmailVerificationCodeHash(passwordEncoder.encode("123456"));
        member.setEmailVerificationExpiresAt(LocalDateTime.now().plusDays(1));
        memberRepository.save(member);

        Throwable second = race(() -> {
            try {
                authService.confirmEmailVerification("2026100102", "000000");
            } catch (ResponseStatusException expectedWrongCode) {
                // The held transaction still commits its attempt.
            }
        }, () -> authService.confirmEmailVerification("2026100102", "000000"));

        assertThat(second).isInstanceOfSatisfying(ResponseStatusException.class,
                ex -> assertThat(ex.getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST));
        assertThat(memberRepository.findById(member.getId()).orElseThrow().getEmailVerificationAttempts())
                .isEqualTo(2);
    }

    @Test
    void aResetConfirmForAnAddressWithoutACodeNeverWaitsForTheRowLock() {
        Member member = saveMember("2026100103");

        // With the row locked elsewhere, an address with no pending code must answer like an unknown
        // one: if the confirm queued behind the lock, timing would show the address is registered.
        Throwable confirm = transactionTemplate.execute(status -> {
            memberRepository.findWithLockById(member.getId()).orElseThrow();
            Future<?> other = pool.submit(() -> authService.confirmPasswordReset(
                    null, member.getEmail(), "000000", "NewPassword1!", "203.0.113.3"));
            try {
                other.get(5, TimeUnit.SECONDS);
                return null;
            } catch (ExecutionException ex) {
                return ex.getCause();
            } catch (Exception ex) {
                return ex;
            }
        });

        assertThat(confirm).isInstanceOfSatisfying(ResponseStatusException.class,
                ex -> assertThat(ex.getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST));
    }

    @Test
    void resetConfirmsThatWaitOnEachOtherBothCountTheirWrongCode() throws Exception {
        Member member = saveMember("2026100104");
        member.setPasswordResetCodeHash(passwordEncoder.encode("123456"));
        member.setPasswordResetExpiresAt(LocalDateTime.now().plusDays(1));
        memberRepository.save(member);

        Throwable second = race(() -> {
            try {
                authService.confirmPasswordReset(null, member.getEmail(), "000000", "NewPassword1!", "203.0.113.4");
            } catch (ResponseStatusException expectedWrongCode) {
                // The held transaction still commits its attempt.
            }
        }, () -> authService.confirmPasswordReset(null, member.getEmail(), "000000", "NewPassword1!", "203.0.113.5"));

        assertThat(second).isInstanceOfSatisfying(ResponseStatusException.class,
                ex -> assertThat(ex.getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST));
        assertThat(memberRepository.findById(member.getId()).orElseThrow().getPasswordResetAttempts())
                .isEqualTo(2);
    }

    /**
     * Runs {@code held} in a transaction that stays open until {@code other} finishes or 300 ms pass,
     * so {@code other} starts while the held request still has the row. Returns what {@code other} threw.
     */
    private Throwable race(Runnable held, Runnable other) throws Exception {
        CountDownLatch heldDone = new CountDownLatch(1);
        CountDownLatch otherFinished = new CountDownLatch(1);
        Future<?> heldTx = pool.submit(() -> transactionTemplate.executeWithoutResult(status -> {
            held.run();
            heldDone.countDown();
            try {
                otherFinished.await(300, TimeUnit.MILLISECONDS);
            } catch (InterruptedException ex) {
                Thread.currentThread().interrupt();
            }
        }));
        assertThat(heldDone.await(10, TimeUnit.SECONDS)).isTrue();
        Future<?> otherTx = pool.submit(() -> {
            try {
                other.run();
            } finally {
                otherFinished.countDown();
            }
        });
        heldTx.get(10, TimeUnit.SECONDS);
        try {
            otherTx.get(10, TimeUnit.SECONDS);
            return null;
        } catch (ExecutionException ex) {
            return ex.getCause();
        }
    }

    private Member saveMember(String studentId) {
        Member member = new Member();
        member.setStudentId(studentId);
        member.setName("홍길동");
        member.setEmail(studentId + "@example.com");
        member.setPassword("encoded-password");
        member.setEmailVerified(true);
        member.setRole(Member.Role.USER);
        return memberRepository.save(member);
    }
}
