package com.coms.backend.config;

import com.coms.backend.domain.Member;
import com.coms.backend.repository.MemberRepository;
import com.coms.backend.service.CtfLabService;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.web.server.ResponseStatusException;

import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.Callable;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Concurrent lab starts on PostgreSQL, the way production runs them (prod profile, Flyway-built schema, READ COMMITTED):
 * the start lock and the one-running-per-member constraint must hold the caps, and start, stop and the access check
 * racing on one member must neither deadlock nor fail. Skipped unless {@code COMS_PG_TEST_URL} is set, like
 * {@link PostgresProductionSchemaTest}.
 */
@EnabledIfEnvironmentVariable(named = "COMS_PG_TEST_URL", matches = ".+")
@ActiveProfiles("prod")
@SpringBootTest(properties = {
        "jwt.secret=test-secret-key-with-at-least-32-chars",
        "cors.allowed-origins=https://coms.kw.ac.kr",
        "spring.jpa.hibernate.ddl-auto=validate",
        "spring.flyway.enabled=true",
        "coms.project-links.enabled=false",
        "coms.ctf.labs.enabled=true",
        // Enough connections that every racing thread is inside its transaction at once.
        "spring.datasource.hikari.maximum-pool-size=40",
        "storage.location=./build/test-uploads/postgres-ctf-lab-race"
})
@org.springframework.context.annotation.Import(com.coms.backend.service.FakeLabdClient.Config.class)
class PostgresCtfLabRaceTest {
    @DynamicPropertySource
    static void postgres(DynamicPropertyRegistry registry) {
        String url = System.getenv("COMS_PG_TEST_URL");
        String user = System.getenv().getOrDefault("COMS_PG_TEST_USER", "postgres");
        String password = System.getenv().getOrDefault("COMS_PG_TEST_PASSWORD", "postgres");
        Flyway.configure().dataSource(url, user, password).cleanDisabled(false).load().clean();
        registry.add("spring.datasource.url", () -> url);
        registry.add("spring.datasource.username", () -> user);
        registry.add("spring.datasource.password", () -> password);
    }

    @Autowired CtfLabService labs;
    @Autowired MemberRepository members;
    @Autowired JdbcTemplate jdbc;
    private int next;

    @Test void racingStartsKeepTheCapsAndRacingStopsAndChecksNeverFail() throws Exception {
        for (int round = 0; round < 3; round++) {
            jdbc.update("DELETE FROM ctf_lab_instance");
            List<String> people = new ArrayList<>();
            for (int i = 0; i < 20; i++) people.add(member());
            assertThat(race(people.stream().<Callable<Integer>>map(person -> () -> status(() -> labs.start(person, "sample"))).toList()))
                    .as("20 members at once").containsOnly(200, 503).filteredOn(code -> code == 200).hasSize(8);
            assertThat(running()).isEqualTo(8);

            jdbc.update("DELETE FROM ctf_lab_instance");
            String one = people.get(0);
            List<Callable<Integer>> same = new ArrayList<>();
            for (int i = 0; i < 15; i++) same.add(() -> status(() -> labs.start(one, "sample")));
            assertThat(race(same)).as("one member, 15 threads").containsOnly(200, 429)
                    .filteredOn(code -> code == 200).hasSize(6); // CtfLabService.STARTS_PER_HOUR
            assertThat(running()).isEqualTo(1);

            // Start, stop and the access check on one member's instance: no deadlock, no error, one running at the end.
            jdbc.update("DELETE FROM ctf_lab_instance");
            String two = people.get(1);
            var instance = labs.start(two, "sample");
            jdbc.update("UPDATE ctf_lab_instance SET last_seen_at = last_seen_at - INTERVAL '5 minutes'");
            List<Callable<Integer>> mixed = new ArrayList<>();
            for (int i = 0; i < 4; i++) mixed.add(() -> status(() -> labs.start(two, "sample")));
            for (int i = 0; i < 4; i++) mixed.add(() -> status(() -> labs.stop(two, "sample", instance.id())));
            for (int i = 0; i < 8; i++) mixed.add(() -> status(() -> labs.authorize(two, instance.id())));
            assertThat(race(mixed)).as("start, stop and check").doesNotContain(500);
            assertThat(running()).isEqualTo(1);
            assertThat(jdbc.queryForObject("SELECT state FROM ctf_lab_instance WHERE id = ?", String.class, instance.id())).isEqualTo("stopped");
        }
    }

    private int running() {
        return jdbc.queryForObject("SELECT COUNT(*) FROM ctf_lab_instance WHERE state = 'running'", Integer.class);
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

    /** 200 for success, the status of a refusal, 500 for anything else (a deadlock or constraint error would land here). */
    private static int status(Runnable call) {
        try {
            call.run();
            return 200;
        } catch (ResponseStatusException refused) {
            return refused.getStatusCode().value();
        } catch (RuntimeException failed) {
            return 500;
        }
    }

    private String member() {
        String studentId = "20993" + String.format("%05d", ++next);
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
