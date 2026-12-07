package com.coms.backend.service;

import com.coms.backend.config.StudyConcurrencyDatabase;
import com.coms.backend.domain.Member;
import com.coms.backend.repository.MemberRepository;
import com.coms.backend.repository.RefreshSessionRepository;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * A logout that lands while a refresh of the same device is still open must not leave the token
 * that refresh just issued alive. Runs on PostgreSQL when COMS_PG_TEST_URL is set (CI), else on H2.
 */
@SpringBootTest(properties = {
        "jwt.secret=test-secret-key-with-at-least-32-chars",
        "storage.location=./build/test-uploads/refresh-logout-race"
})
class RefreshLogoutRaceTest extends StudyConcurrencyDatabase {

    private static final String STUDENT = "2026000095";

    @DynamicPropertySource
    static void database(DynamicPropertyRegistry registry) {
        StudyConcurrencyDatabase.configure(registry, "refresh_logout_race");
    }

    @Autowired
    private RefreshSessionService sessions;
    @Autowired
    private RefreshSessionRepository sessionRepository;
    @Autowired
    private MemberRepository memberRepository;
    @Autowired
    private PlatformTransactionManager transactionManager;

    @BeforeEach
    void setUp() {
        cleanUp();
        Member member = new Member();
        member.setStudentId(STUDENT);
        member.setName("로그아웃");
        member.setEmail(STUDENT + "@example.com");
        member.setPassword("unused");
        member.setRole(Member.Role.USER);
        member.setEmailVerified(true);
        memberRepository.save(member);
    }

    @AfterEach
    void cleanUp() {
        sessionRepository.deleteAll();
        memberRepository.deleteAll();
    }

    @Test
    void logoutDuringAnOpenRefreshAlsoRevokesTheTokenThatRefreshIssued() throws Exception {
        RefreshSessionService.Result login = sessions.openSession(STUDENT, false);
        TransactionTemplate tx = new TransactionTemplate(transactionManager);
        CountDownLatch rotated = new CountDownLatch(1);
        CountDownLatch commit = new CountDownLatch(1);

        // The refresh has claimed the old token and inserted the new one, but not committed yet.
        CompletableFuture<RefreshSessionService.Result> refresh = CompletableFuture.supplyAsync(() -> tx.execute(status -> {
            RefreshSessionService.Result result = sessions.rotate(STUDENT, login.jti(), login.family(), false);
            rotated.countDown();
            await(commit);
            return result;
        }));
        assertThat(rotated.await(10, TimeUnit.SECONDS)).isTrue();
        CompletableFuture<Void> logout = CompletableFuture.runAsync(() -> tx.executeWithoutResult(status ->
                sessions.revokeFamily(login.family())));
        Thread.sleep(500); // let the logout reach the rows the open refresh holds
        commit.countDown();

        assertThat(refresh.get(10, TimeUnit.SECONDS).outcome()).isEqualTo(RefreshSessionService.Outcome.ROTATED);
        logout.get(10, TimeUnit.SECONDS);
        assertThat(sessionRepository.existsByFamilyAndRevokedAtIsNull(login.family()))
                .as("a session of the logged-out family is still live").isFalse();
    }

    private static void await(CountDownLatch latch) {
        try {
            latch.await(10, TimeUnit.SECONDS);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
    }
}
