package com.coms.backend.service;

import com.coms.backend.domain.Member;
import com.coms.backend.repository.MemberRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.context.annotation.Primary;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.jdbc.datasource.DelegatingDataSource;
import org.springframework.transaction.CannotCreateTransactionException;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.TransactionStatus;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;

import javax.sql.DataSource;
import java.sql.Connection;
import java.sql.SQLException;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.Callable;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;

import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.Assertions.assertTimeoutPreemptively;

@SpringBootTest(properties = {
        "jwt.secret=test-secret-key-with-at-least-32-chars",
        "cors.allowed-origins=https://coms.kw.ac.kr",
        // Racing starts wait on the start lock; H2's default one-second lock timeout is too tight for a slow runner.
        "spring.datasource.url=jdbc:h2:mem:ctf-lab-service;MODE=PostgreSQL;DB_CLOSE_DELAY=-1;LOCK_TIMEOUT=20000",
        "spring.sql.init.schema-locations=classpath:db/migration/V120__club_forms.sql,classpath:db/migration/V121__external_opportunities.sql,classpath:db/migration/V136__opportunity_auto_approval.sql,classpath:db/init/attendance_code_lock.sql,classpath:db/migration/V170__ctf_lab_instances.sql,classpath:db/migration/V171__seed_ctf_lab_start_lock.sql,classpath:db/migration/V172__ctf_lab_instance_starting.sql",
        "storage.location=./build/test-uploads/ctf-lab-service",
        "coms.ctf.labs.enabled=true"
})
@Import({CtfLabServiceIntegrationTest.ClockConfig.class, FakeLabdClient.Config.class})
class CtfLabServiceIntegrationTest {
    private static final Instant T0 = Instant.parse("2026-12-16T01:00:00Z");
    private static final AtomicInteger NEXT_MEMBER = new AtomicInteger();

    static final class TestClock extends Clock {
        volatile Instant now = T0;
        @Override public ZoneId getZone() { return ZoneOffset.UTC; }
        @Override public Clock withZone(ZoneId zone) {
            TestClock self = this;
            return new Clock() {
                @Override public ZoneId getZone() { return zone; }
                @Override public Clock withZone(ZoneId other) { return self.withZone(other); }
                @Override public Instant instant() { return self.instant(); }
            };
        }
        @Override public Instant instant() { return now; }
    }

    @TestConfiguration
    static class ClockConfig {
        @Bean @Primary TestClock ctfLabTestClock() { return new TestClock(); }
    }

    @Autowired TestClock clock;
    @Autowired CtfLabService labs;
    @Autowired MemberRepository members;
    @Autowired JdbcClient jdbc;
    @Autowired PlatformTransactionManager transactions;
    @Autowired FakeLabdClient labd;
    @Autowired CtfLabFlags flags;
    @Autowired CtfLabCatalog catalog;
    @Autowired DataSource dataSource;

    @BeforeEach void reset() {
        clock.now = T0;
        jdbc.sql("DELETE FROM ctf_lab_instance").update();
        labd.reset();
    }

    @Test void aStartIsStartingWhileLabdWorksAndRunningOnceItAnswers() {
        String member = member();
        List<String> during = new ArrayList<>();
        labd.duringStart = id -> during.add(state(id));
        var instance = labs.start(member, "sample");
        assertThat(during).containsExactly(CtfLabService.STARTING);
        assertThat(instance.state()).isEqualTo(CtfLabService.RUNNING);
        assertThat(state(instance.id())).isEqualTo(CtfLabService.RUNNING);
        long memberId = jdbc.sql("SELECT id FROM members WHERE student_id = :s").param("s", member).query(Long.class).single();
        assertThat(labd.calls).containsExactly("start sample " + instance.id() + " " + flags.flag("sample", memberId, instance.id()));
        assertThat(labd.containers).containsExactly(instance.id());
    }

    @Test void aStartLabdRefusesIsStoppedAndAnswered503() {
        String member = member();
        labd.failStarts = true;
        assertThat(status(() -> labs.start(member, "sample"))).isEqualTo(503);
        String id = jdbc.sql("SELECT id FROM ctf_lab_instance").query(String.class).single();
        assertThat(state(id)).isEqualTo("stopped");
        assertThat(labd.calls).last().isEqualTo("stop " + id);
        assertThat(running()).isZero();
        // The member's slot is free again.
        labd.failStarts = false;
        assertThat(status(() -> labs.start(member, "sample"))).isEqualTo(200);
    }

    /** labd started the lab, then the database failed: the start is 503, the row ends and the container stops. */
    @Test void aDatabaseFailureAfterLabdStartedEndsTheRowAndStopsTheContainer() {
        String member = member();
        var down = new java.util.concurrent.atomic.AtomicBoolean();
        PlatformTransactionManager failing = new PlatformTransactionManager() {
            @Override public TransactionStatus getTransaction(TransactionDefinition definition) {
                if (down.get()) throw new CannotCreateTransactionException("the database went away");
                return transactions.getTransaction(definition);
            }
            @Override public void commit(TransactionStatus status) { transactions.commit(status); }
            @Override public void rollback(TransactionStatus status) { transactions.rollback(status); }
        };
        var service = new CtfLabService(true, 8, catalog, flags, labd, jdbc, failing, clock);
        labd.duringStart = id -> down.set(true);
        assertThat(status(() -> service.start(member, "sample"))).isEqualTo(503);
        String id = jdbc.sql("SELECT id FROM ctf_lab_instance").query(String.class).single();
        assertThat(state(id)).isEqualTo("stopped");
        assertThat(labd.containers).isEmpty();
        assertThat(labd.calls).last().isEqualTo("stop " + id);
    }

    /** labd refused the start and the database went away too: the container is still stopped, and the answer is 503. */
    @Test void aDatabaseFailureAfterLabdRefusedTheStartStillStopsTheContainer() {
        String member = member();
        var down = new java.util.concurrent.atomic.AtomicBoolean();
        DataSource failing = new DelegatingDataSource(dataSource) {
            @Override public Connection getConnection() throws SQLException {
                if (down.get()) throw new SQLException("the database went away");
                return super.getConnection();
            }
        };
        var service = new CtfLabService(true, 8, catalog, flags, labd, JdbcClient.create(failing),
                new DataSourceTransactionManager(failing), clock);
        labd.failStarts = true;
        labd.duringStart = id -> down.set(true);
        assertThat(status(() -> service.start(member, "sample"))).isEqualTo(503);
        String id = jdbc.sql("SELECT id FROM ctf_lab_instance").query(String.class).single();
        assertThat(state(id)).isEqualTo("starting"); // the sweep ends it after START_TIMEOUT
        assertThat(labd.calls).last().isEqualTo("stop " + id);
    }

    /** A start holds a place for START_TIMEOUT after it began, however recent its last_seen_at. */
    @Test void aStartThatNeverFinishedStopsCountingAfterTheStartTimeout() {
        for (int i = 0; i < 8; i++) {
            jdbc.sql("""
                    INSERT INTO ctf_lab_instance (id, member_id, lab_id, state, running_member_id, created_at, expires_at, last_seen_at)
                    SELECT :id, id, 'sample', 'starting', id, :at, :expires, :at FROM members WHERE student_id = :s""")
                    .param("id", "%016x".formatted(0xc0ffee00L + i)).param("s", member()).param("at", java.sql.Timestamp.from(T0))
                    .param("expires", java.sql.Timestamp.from(T0.plus(CtfLabService.LIFETIME))).update();
        }
        clock.now = T0.plus(CtfLabService.START_TIMEOUT).minusMillis(1);
        assertThat(status(() -> labs.start(member(), "sample"))).isEqualTo(503);
        clock.now = T0.plus(CtfLabService.START_TIMEOUT);
        assertThat(status(() -> labs.start(member(), "sample"))).isEqualTo(200);
    }

    @Test void theSweepStopsCallingLabdAfterItsFirstFailure() {
        var first = labs.start(member(), "sample");
        var second = labs.start(member(), "sample");
        clock.now = T0.plus(CtfLabService.IDLE);
        labd.failStops = true;
        labd.calls.clear();
        labs.sweep();
        // The database still ends both; labd is asked once, then left alone until the next run.
        assertThat(state(first.id())).isEqualTo("stopped");
        assertThat(state(second.id())).isEqualTo("stopped");
        assertThat(labd.calls).hasSize(1).first().asString().startsWith("stop ");
        labd.failStops = false;
        labs.sweep();
        assertThat(labd.calls).contains("list", "stop " + first.id(), "stop " + second.id());
        assertThat(labd.containers).isEmpty();
    }

    @Test void withoutTheLabdSecretNoStartIsTakenOrCounted() {
        String member = member();
        labd.ready = false;
        assertThat(status(() -> labs.start(member, "sample"))).isEqualTo(503);
        assertThat(rows("1 = 1")).isZero();
        assertThat(labd.calls).isEmpty();
    }

    @Test void stoppingAnInstanceAndReplacingItStopTheirContainers() {
        String member = member();
        var first = labs.start(member, "sample");
        var second = labs.start(member, "sample");
        assertThat(labd.containers).containsExactly(second.id());
        labs.stop(member, "sample", second.id());
        assertThat(labd.containers).isEmpty();
        assertThat(labd.calls).filteredOn(call -> call.startsWith("stop ")).containsExactly("stop " + first.id(), "stop " + second.id());
    }

    /** A second start of the same member lands while labd is still starting the first: the first ends, its container too. */
    @Test void aNewerStartWhileLabdIsStartingEndsTheOlderOne() {
        String member = member();
        List<CtfLabService.Instance> newer = new ArrayList<>();
        var once = new java.util.concurrent.atomic.AtomicBoolean();
        labd.duringStart = id -> { if (once.compareAndSet(false, true)) newer.add(labs.start(member, "sample")); };
        var older = labs.start(member, "sample");
        assertThat(older.state()).isEqualTo("stopped");
        assertThat(state(newer.get(0).id())).isEqualTo(CtfLabService.RUNNING);
        assertThat(labd.containers).containsExactly(newer.get(0).id());
        assertThat(running()).isEqualTo(1);
    }

    @Test void theSweepEndsInstancesAndReconcilesWithLabd() {
        var idle = labs.start(member(), "sample");
        clock.now = T0.plus(Duration.ofMinutes(10));
        var crashed = labs.start(member(), "sample");
        var kept = labs.start(member(), "sample");
        labd.containers.remove(crashed.id());
        labd.containers.add("aaaaaaaaaaaaaaaa"); // a container with no row
        String cutShort = "bbbbbbbbbbbbbbbb";
        jdbc.sql("""
                INSERT INTO ctf_lab_instance (id, member_id, lab_id, state, running_member_id, created_at, expires_at, last_seen_at)
                SELECT :id, id, 'sample', 'starting', id, :at, :expires, :at FROM members WHERE student_id = :s""")
                .param("id", cutShort).param("s", member()).param("at", java.sql.Timestamp.from(T0.plus(Duration.ofMinutes(14))))
                .param("expires", java.sql.Timestamp.from(T0.plus(Duration.ofMinutes(74)))).update();
        clock.now = T0.plus(CtfLabService.IDLE); // the first is idle now; the others are not
        labs.sweep();
        assertThat(state(idle.id())).isEqualTo("stopped");
        assertThat(state(crashed.id())).isEqualTo("stopped");
        assertThat(state(kept.id())).isEqualTo(CtfLabService.RUNNING);
        assertThat(state(cutShort)).isEqualTo(CtfLabService.STARTING);
        assertThat(labd.containers).containsExactly(kept.id());
        assertThat(labd.calls).contains("stop " + idle.id(), "stop " + crashed.id(), "stop aaaaaaaaaaaaaaaa");

        clock.now = T0.plus(Duration.ofMinutes(14)).plus(CtfLabService.START_TIMEOUT);
        labs.sweep();
        assertThat(state(cutShort)).isEqualTo("stopped");
        assertThat(state(kept.id())).isEqualTo(CtfLabService.RUNNING);
        // labd unreachable: the database still ends what has ended.
        labd.ready = false;
        clock.now = T0.plus(Duration.ofMinutes(10)).plus(CtfLabService.IDLE);
        labs.sweep();
        assertThat(state(kept.id())).isEqualTo("stopped");
    }

    @Test void aStartRunsForTheFixedLifetime() {
        String member = member();
        var instance = labs.start(member, "sample");
        assertThat(instance.id()).matches("[0-9a-f]{16}");
        assertThat(instance.expiresAt()).isEqualTo(T0.plus(Duration.ofMinutes(60)));
        assertThat(instance.lastSeenAt()).isEqualTo(T0);
        assertThat(jdbc.sql("SELECT expires_at FROM ctf_lab_instance WHERE id = :id").param("id", instance.id())
                .query(java.sql.Timestamp.class).single().toInstant()).isEqualTo(instance.expiresAt());
        assertThat(instance.usableAt(T0.plus(Duration.ofMinutes(14)))).isTrue();
    }

    @Test void aMemberStartsSixTimesAnHour() {
        String member = member();
        for (int i = 0; i < CtfLabService.STARTS_PER_HOUR; i++) assertThat(status(() -> labs.start(member, "sample"))).isEqualTo(200);
        assertThat(status(() -> labs.start(member, "sample"))).isEqualTo(429);
        clock.now = T0.plus(Duration.ofHours(1)).minusMillis(1);
        assertThat(status(() -> labs.start(member, "sample"))).isEqualTo(429);
        clock.now = T0.plus(Duration.ofHours(1));
        assertThat(status(() -> labs.start(member, "sample"))).isEqualTo(200);
        assertThat(rows("member_id = (SELECT id FROM members WHERE student_id = '" + member + "')")).isEqualTo(7);
        assertThat(running()).isEqualTo(1);
    }

    @Test void aNewStartStopsTheMembersPreviousInstance() {
        String member = member();
        var first = labs.start(member, "sample");
        clock.now = T0.plus(Duration.ofMinutes(3));
        var second = labs.start(member, "sample");
        assertThat(state(first.id())).isEqualTo("stopped");
        assertThat(state(second.id())).isEqualTo(CtfLabService.RUNNING);
        // A stopped instance ended at the stop.
        assertThat(jdbc.sql("SELECT expires_at FROM ctf_lab_instance WHERE id = :id").param("id", first.id())
                .query(java.sql.Timestamp.class).single().toInstant()).isEqualTo(clock.now);
        assertThat(running()).isEqualTo(1);
    }

    @Test void eightRunInAllAndOnlyInstancesThatHaveNotEndedCount() {
        List<String> people = new ArrayList<>();
        for (int i = 0; i < 9; i++) people.add(member());
        for (int i = 0; i < 8; i++) {
            String person = people.get(i);
            assertThat(status(() -> labs.start(person, "sample"))).isEqualTo(200);
        }
        assertThat(status(() -> labs.start(people.get(8), "sample"))).isEqualTo(503);
        // A member who is already running replaces their own instance, so the count stays at eight.
        assertThat(status(() -> labs.start(people.get(0), "sample"))).isEqualTo(200);
        assertThat(running()).isEqualTo(8);
        // Fifteen idle minutes end every instance even though no cleanup has marked them stopped yet.
        clock.now = T0.plus(CtfLabService.IDLE);
        assertThat(status(() -> labs.start(people.get(8), "sample"))).isEqualTo(200);
    }

    @Test void aMemberAtTheHourlyLimitIsRefusedWithoutWaitingForTheStartLock() throws Exception {
        String member = member();
        for (int i = 0; i < CtfLabService.STARTS_PER_HOUR; i++) labs.start(member, "sample");
        var held = new CountDownLatch(1);
        var release = new CountDownLatch(1);
        try (var executor = Executors.newSingleThreadExecutor()) {
            var holder = executor.submit(() -> new TransactionTemplate(transactions).execute(status -> {
                jdbc.sql("SELECT id FROM ctf_lab_start_lock WHERE id = 1 FOR UPDATE").query(Integer.class).single();
                held.countDown();
                try { release.await(); } catch (InterruptedException stop) { Thread.currentThread().interrupt(); }
                return null;
            }));
            assertThat(held.await(10, TimeUnit.SECONDS)).isTrue();
            try {
                // Another transaction holds the start lock: a start that took it would wait out the 20-second lock timeout.
                assertTimeoutPreemptively(Duration.ofSeconds(5), () -> assertThat(status(() -> labs.start(member, "sample"))).isEqualTo(429));
            } finally {
                release.countDown();
            }
            holder.get();
        }
    }

    @Test void theAccessCheckEndsExactlyAtTheIdleCutoff() {
        String alive = member();
        var kept = labs.start(alive, "sample");
        clock.now = T0.plus(CtfLabService.IDLE).minusMillis(1);
        assertThat(status(() -> labs.authorize(alive, kept.id()))).isEqualTo(200);
        assertThat(lastSeen(kept.id())).isEqualTo(clock.now);

        clock.now = T0;
        String idle = member();
        var ended = labs.start(idle, "sample");
        clock.now = T0.plus(CtfLabService.IDLE);
        assertThat(status(() -> labs.authorize(idle, ended.id()))).isEqualTo(401);
        assertThat(lastSeen(ended.id())).isEqualTo(T0);
    }

    /** The access check reads "running", then a stop commits before its write: the write sees the stop and answers 401. */
    @Test void aStopThatLandsBetweenTheReadAndTheWriteIsNotUndone() throws Exception {
        String member = member();
        var instance = labs.start(member, "sample");
        clock.now = T0.plus(java.time.Duration.ofMinutes(1)); // past SEEN_EVERY, so the check writes
        var held = new CountDownLatch(1);
        var release = new CountDownLatch(1);
        try (var executor = Executors.newFixedThreadPool(2)) {
            var stopper = executor.submit(() -> new TransactionTemplate(transactions).execute(status -> {
                jdbc.sql("UPDATE ctf_lab_instance SET state = 'stopped', running_member_id = NULL, expires_at = :at WHERE id = :id")
                        .param("at", java.sql.Timestamp.from(clock.now)).param("id", instance.id()).update();
                held.countDown();
                try { release.await(); } catch (InterruptedException stop) { Thread.currentThread().interrupt(); }
                return null;
            }));
            assertThat(held.await(10, TimeUnit.SECONDS)).isTrue();
            var check = executor.submit(() -> status(() -> labs.authorize(member, instance.id())));
            Thread.sleep(500); // the check reads the committed "running" row, then waits on the stop's row lock
            release.countDown();
            stopper.get();
            assertThat(check.get(20, TimeUnit.SECONDS)).isEqualTo(401);
        }
        assertThat(state(instance.id())).isEqualTo("stopped");
        assertThat(lastSeen(instance.id())).isEqualTo(T0);
    }

    @Test void racingStartsNeverPassTheCaps() throws Exception {
        List<String> people = new ArrayList<>();
        for (int i = 0; i < 12; i++) people.add(member());
        assertThat(race(people.stream().<Callable<Integer>>map(person -> () -> status(() -> labs.start(person, "sample"))).toList()))
                .containsOnly(200, 503).filteredOn(code -> code == 200).hasSize(8);
        assertThat(running()).isEqualTo(8);

        jdbc.sql("DELETE FROM ctf_lab_instance").update();
        String one = people.get(0);
        List<Callable<Integer>> same = new ArrayList<>();
        for (int i = 0; i < 10; i++) same.add(() -> status(() -> labs.start(one, "sample")));
        assertThat(race(same)).containsOnly(200, 429).filteredOn(code -> code == 200).hasSize(CtfLabService.STARTS_PER_HOUR);
        assertThat(running()).isEqualTo(1);
        assertThat(rows("1 = 1")).isEqualTo(CtfLabService.STARTS_PER_HOUR);
    }

    private static List<Integer> race(List<Callable<Integer>> calls) throws Exception {
        var go = new CountDownLatch(1);
        try (var executor = Executors.newFixedThreadPool(calls.size())) {
            var futures = calls.stream().map(call -> executor.submit(() -> { go.await(); return call.call(); })).toList();
            go.countDown();
            List<Integer> codes = new ArrayList<>();
            for (var future : futures) codes.add(future.get());
            return codes;
        }
    }

    private static int status(Runnable call) {
        try {
            call.run();
            return 200;
        } catch (ResponseStatusException refused) {
            return refused.getStatusCode().value();
        }
    }

    private int running() { return rows("state = 'running'"); }

    private int rows(String where) {
        return jdbc.sql("SELECT COUNT(*) FROM ctf_lab_instance WHERE " + where).query(Integer.class).single();
    }

    private Instant lastSeen(String id) {
        return jdbc.sql("SELECT last_seen_at FROM ctf_lab_instance WHERE id = :id").param("id", id).query(java.sql.Timestamp.class).single().toInstant();
    }

    private String state(String id) {
        return jdbc.sql("SELECT state FROM ctf_lab_instance WHERE id = :id").param("id", id).query(String.class).single();
    }

    private String member() {
        String studentId = "20991" + String.format("%05d", NEXT_MEMBER.incrementAndGet());
        Member member = new Member();
        member.setStudentId(studentId);
        member.setName("가상 회원");
        member.setEmail(studentId + "@example.invalid");
        member.setPassword("unused");
        member.setRole(Member.Role.ASSOCIATE);
        members.saveAndFlush(member);
        return studentId;
    }
}
