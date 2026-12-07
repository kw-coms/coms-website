package com.coms.backend.service;

import com.coms.backend.domain.Member;
import com.coms.backend.dto.RoleUpdateRequest;
import com.coms.backend.repository.MemberRepository;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.HttpStatus;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;

import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.function.Consumer;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Two changes to two different 회장 accounts used to each count "2 admins" and both pass, leaving
 * none. The first change below is held open (uncommitted) while the second one runs, which is the
 * window in which both used to see the old count.
 */
@SpringBootTest(properties = {
        "jwt.secret=test-secret-key-with-at-least-32-chars",
        "spring.datasource.url=jdbc:h2:mem:admin-last-admin-concurrency-test;MODE=PostgreSQL;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1",
        "storage.location=./build/test-uploads/admin-last-admin-concurrency",
        "mail.enabled=false"
})
class AdminLastAdminConcurrencyTest {

    @Autowired
    private AdminService adminService;

    @Autowired
    private MemberRepository memberRepository;

    @Autowired
    private TransactionTemplate transactionTemplate;

    private final ExecutorService pool = Executors.newFixedThreadPool(2);

    private Member first;
    private Member second;

    @BeforeEach
    void setUp() {
        memberRepository.deleteAll();
        first = saveAdmin("2020000001");
        second = saveAdmin("2020000002");
    }

    @AfterEach
    void tearDown() {
        pool.shutdownNow();
        memberRepository.deleteAll();
    }

    @Test
    @DisplayName("two admins demoted at the same time leave one admin")
    void concurrentDemotionsKeepOneAdmin() throws Exception {
        Throwable secondFailure = race(
                service -> service.updateRole(first.getId(), new RoleUpdateRequest("USER")),
                () -> adminService.updateRole(second.getId(), new RoleUpdateRequest("USER")));

        assertConflict(secondFailure);
        assertThat(memberRepository.countByRole(Member.Role.ADMIN)).isEqualTo(1);
    }

    @Test
    @DisplayName("two admins deleted at the same time leave one admin")
    void concurrentDeletesKeepOneAdmin() throws Exception {
        Throwable secondFailure = race(
                service -> service.deleteMember(first.getId()),
                () -> adminService.deleteMember(second.getId()));

        assertConflict(secondFailure);
        assertThat(memberRepository.countByRole(Member.Role.ADMIN)).isEqualTo(1);
    }

    @Test
    @DisplayName("an admin withdrawing while the other admin is demoted leaves one admin")
    void withdrawalRacingDemotionKeepsOneAdmin() throws Exception {
        Throwable secondFailure = race(
                service -> service.updateRole(first.getId(), new RoleUpdateRequest("USER")),
                () -> adminService.deleteByStudentId(second.getStudentId()));

        assertConflict(secondFailure);
        assertThat(memberRepository.countByRole(Member.Role.ADMIN)).isEqualTo(1);
    }

    @Test
    @DisplayName("a role change waits on its target before it takes any admin row, so it cannot deadlock")
    void roleChangeTakesItsTargetInIdOrderWithTheAdmins() throws Exception {
        // agy's case: member U (lower id) has just become an admin, and another admin change
        // locks U then the older admin A in id order while this role change on U is in flight.
        memberRepository.deleteAll();
        Member target = saveAdmin("2020000010");
        target.setRole(Member.Role.USER);
        target = memberRepository.save(target);
        Member admin = saveAdmin("2020000011");
        Long targetId = target.getId();
        Long adminId = admin.getId();
        assertThat(targetId).isLessThan(adminId);

        CountDownLatch targetLocked = new CountDownLatch(1);
        Future<?> idOrdered = pool.submit(() -> transactionTemplate.executeWithoutResult(status -> {
            memberRepository.findWithLockById(targetId).orElseThrow();
            targetLocked.countDown();
            try {
                Thread.sleep(300);
            } catch (InterruptedException ex) {
                Thread.currentThread().interrupt();
            }
            memberRepository.findWithLockById(adminId).orElseThrow();
        }));
        assertThat(targetLocked.await(10, TimeUnit.SECONDS)).isTrue();
        Future<?> roleChange = pool.submit(() ->
                adminService.updateRole(targetId, new RoleUpdateRequest("VICE_PRESIDENT")));

        // Taking the admin rows first and the target later, the role change held A while waiting
        // for U, and the id-ordered transaction held U while waiting for A.
        idOrdered.get(10, TimeUnit.SECONDS);
        roleChange.get(10, TimeUnit.SECONDS);
        assertThat(memberRepository.findById(targetId).orElseThrow().getRole()).isEqualTo(Member.Role.VICE_PRESIDENT);
    }

    /**
     * Runs {@code held} in a transaction that stays open until {@code other} has finished (without
     * the fix) or for 300 ms while {@code other} waits on the lock (with it), then commits.
     *
     * @return what {@code other} threw, or null when it succeeded
     */
    private Throwable race(Consumer<AdminService> held, Runnable other) throws Exception {
        CountDownLatch heldChangeMade = new CountDownLatch(1);
        CountDownLatch otherFinished = new CountDownLatch(1);
        Future<?> heldTx = pool.submit(() -> transactionTemplate.executeWithoutResult(status -> {
            held.accept(adminService);
            heldChangeMade.countDown();
            try {
                otherFinished.await(300, TimeUnit.MILLISECONDS);
            } catch (InterruptedException ex) {
                Thread.currentThread().interrupt();
            }
        }));
        assertThat(heldChangeMade.await(10, TimeUnit.SECONDS)).isTrue();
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

    private static void assertConflict(Throwable failure) {
        assertThat(failure)
                .as("the second change has to be refused once the first one has committed")
                .isInstanceOfSatisfying(ResponseStatusException.class,
                        ex -> assertThat(ex.getStatusCode()).isEqualTo(HttpStatus.CONFLICT));
    }

    private Member saveAdmin(String studentId) {
        Member member = new Member();
        member.setStudentId(studentId);
        member.setName("회장");
        member.setEmail(studentId + "@example.com");
        member.setPassword("encoded-password");
        member.setEmailVerified(true);
        member.setRole(Member.Role.ADMIN);
        return memberRepository.save(member);
    }
}
