package com.coms.backend.service;

import com.coms.backend.domain.Member;
import com.coms.backend.dto.CtfDto.CtfArtifact;
import com.coms.backend.dto.CtfDto.CtfSubmission;
import com.coms.backend.repository.MemberRepository;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.context.annotation.Primary;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.web.server.ResponseStatusException;

import java.nio.file.Files;
import java.nio.file.Path;
import java.security.SecureRandom;
import java.sql.Timestamp;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.concurrent.atomic.AtomicInteger;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.when;

/** CtfService.submit's lab branch with a key written to a temp file for this run only. */
@SpringBootTest(properties = {
        "jwt.secret=test-secret-key-with-at-least-32-chars",
        "cors.allowed-origins=https://coms.kw.ac.kr",
        "spring.datasource.url=jdbc:h2:mem:ctf-lab-flag;MODE=PostgreSQL;DB_CLOSE_DELAY=-1",
        "spring.sql.init.schema-locations=classpath:db/migration/V120__club_forms.sql,classpath:db/migration/V121__external_opportunities.sql,classpath:db/migration/V136__opportunity_auto_approval.sql,classpath:db/init/attendance_code_lock.sql,classpath:db/migration/V139__ctf_solves.sql,classpath:db/migration/V141__ctf_votes_comments.sql,classpath:db/migration/V170__ctf_lab_instances.sql,classpath:db/migration/V171__seed_ctf_lab_start_lock.sql,classpath:db/migration/V172__ctf_lab_instance_starting.sql",
        "storage.location=./build/test-uploads/ctf-lab-flag",
        "coms.ctf.labs.enabled=true"
})
@Import(CtfLabFlagSubmitIntegrationTest.Config.class)
class CtfLabFlagSubmitIntegrationTest {
    private static final String CHALLENGE = "web-lab-sample";
    private static final Instant T0 = Instant.parse("2026-12-16T01:00:00Z");
    private static final AtomicInteger NEXT_MEMBER = new AtomicInteger();
    private static final Path KEY = randomKeyFile();

    private static Path randomKeyFile() {
        try {
            byte[] key = new byte[32];
            new SecureRandom().nextBytes(key);
            Path file = Files.createTempFile("ctf-lab-key", null);
            return Files.write(file, key);
        } catch (java.io.IOException e) {
            throw new IllegalStateException(e);
        }
    }

    @DynamicPropertySource
    static void key(DynamicPropertyRegistry registry) { registry.add("coms.ctf.lab-key-file", KEY::toString); }

    @AfterAll
    static void removeKey() throws Exception { Files.deleteIfExists(KEY); }

    @TestConfiguration
    static class Config {
        @Bean @Primary CtfLabServiceIntegrationTest.TestClock ctfLabFlagTestClock() { return new CtfLabServiceIntegrationTest.TestClock(); }
        @Bean @Primary CtfLabCatalog ctfLabFlagCatalog() { return new CtfLabCatalog(List.of(new CtfLabCatalog.Lab("sample", CHALLENGE))); }
        @Bean @Primary FakeLabdClient ctfLabFlagLabd() { return new FakeLabdClient(); }
    }

    @Autowired CtfLabServiceIntegrationTest.TestClock clock;
    @Autowired CtfService ctf;
    @Autowired CtfLabService labs;
    @Autowired CtfLabFlags flags;
    @Autowired MemberRepository members;
    @Autowired JdbcClient jdbc;
    @Autowired PermissionService permissions;
    @Autowired CtfLabCatalog labCatalog;
    @Autowired FakeLabdClient labd;
    @Autowired org.springframework.transaction.PlatformTransactionManager transactions;
    @MockitoBean CtfCatalog catalog;

    @BeforeEach void reset() {
        clock.now = T0;
        jdbc.sql("DELETE FROM ctf_lab_instance").update();
        when(catalog.get(CHALLENGE)).thenReturn(new CtfCatalog.Source(CHALLENGE, 1, "실습", "WEB", "BEGINNER", 3, "요약", "설명", "힌트",
                "COMS{...}", List.of(new CtfArtifact("안내", "실습을 시작하세요")), null));
    }

    @Test void aFlagCountsOnlyForTheMemberWhoseInstanceItCameFrom() {
        var alice = member();
        var bob = member();
        var aliceInstance = labs.start(alice.getStudentId(), "sample");
        var bobInstance = labs.start(bob.getStudentId(), "sample");
        String aliceFlag = flags.flag("sample", alice.getId(), aliceInstance.id());
        String bobFlag = flags.flag("sample", bob.getId(), bobInstance.id());

        assertThat(submit(bob, aliceFlag).correct()).isFalse();
        assertThat(submit(alice, bobFlag).correct()).isFalse();
        // A flag made for an instance Alice never had, and the right shape with nothing behind it.
        assertThat(submit(alice, flags.flag("sample", alice.getId(), "0123456789abcdef")).correct()).isFalse();
        assertThat(submit(alice, "COMS{" + "0".repeat(32) + "}").correct()).isFalse();
        var first = submit(alice, aliceFlag);
        assertThat(first.correct()).isTrue();
        assertThat(first.firstSolve()).isTrue();
        assertThat(submit(alice, aliceFlag).firstSolve()).isFalse();
        assertThat(submit(bob, bobFlag).correct()).isTrue();
    }

    @Test void aFlagStillCountsForTenMinutesAfterItsInstanceEnded() {
        // Idle: the instance ends 15 minutes after its last request.
        var idle = member();
        String idleFlag = flags.flag("sample", idle.getId(), labs.start(idle.getStudentId(), "sample").id());
        clock.now = T0.plus(CtfLabService.IDLE).plus(CtfLabService.FLAG_GRACE).minusMillis(1);
        assertThat(submit(idle, idleFlag).correct()).isTrue();
        clock.now = T0.plus(CtfLabService.IDLE).plus(CtfLabService.FLAG_GRACE);
        assertThat(submit(idle, idleFlag).correct()).isFalse();

        // Stopped by a new start: the old flag counts until ten minutes after the stop, the new one goes on.
        clock.now = T0;
        var restarted = member();
        String oldFlag = flags.flag("sample", restarted.getId(), labs.start(restarted.getStudentId(), "sample").id());
        clock.now = T0.plus(Duration.ofMinutes(2));
        String newFlag = flags.flag("sample", restarted.getId(), labs.start(restarted.getStudentId(), "sample").id());
        clock.now = T0.plus(Duration.ofMinutes(12)).minusMillis(1);
        assertThat(submit(restarted, oldFlag).correct()).isTrue();
        clock.now = T0.plus(Duration.ofMinutes(12));
        assertThat(submit(restarted, oldFlag).correct()).isFalse();
        assertThat(submit(restarted, newFlag).correct()).isTrue();

        // Kept busy to the end of its lifetime: ten minutes past the sixtieth.
        clock.now = T0;
        var busy = member();
        var instance = labs.start(busy.getStudentId(), "sample");
        jdbc.sql("UPDATE ctf_lab_instance SET last_seen_at = :at WHERE id = :id")
                .param("at", Timestamp.from(T0.plus(Duration.ofMinutes(59)))).param("id", instance.id()).update();
        String busyFlag = flags.flag("sample", busy.getId(), instance.id());
        clock.now = T0.plus(CtfLabService.LIFETIME).plus(CtfLabService.FLAG_GRACE).minusMillis(1);
        assertThat(submit(busy, busyFlag).correct()).isTrue();
        clock.now = T0.plus(CtfLabService.LIFETIME).plus(CtfLabService.FLAG_GRACE);
        assertThat(submit(busy, busyFlag).correct()).isFalse();
    }

    /** CTF_LABS_ENABLED off is the switch-off: the lab's challenge does not exist for members (404), and a flag from an earlier instance is not graded. */
    @Test void whileLabsAreOffEvenAValidInstanceFlagIsNotGraded() {
        var member = member();
        String flag = flags.flag("sample", member.getId(), labs.start(member.getStudentId(), "sample").id());
        var labsOff = new CtfLabService(false, 8, labCatalog, flags, labd, jdbc, transactions, clock);
        var ctfOff = new CtfService(catalog, jdbc, members, permissions, clock, labCatalog, labsOff);
        assertThatThrownBy(() -> ctfOff.submit(member.getStudentId(), CHALLENGE, new CtfSubmission(flag)))
                .isInstanceOfSatisfying(ResponseStatusException.class, refused -> assertThat(refused.getStatusCode().value()).isEqualTo(404));
        assertThat(labsOff.acceptsFlag(member.getId(), "sample", flag)).isFalse();
        assertThat(solves(member)).isZero();
        // The same flag with labs on: it was a valid flag all along.
        assertThat(submit(member, flag).correct()).isTrue();
        assertThat(solves(member)).isEqualTo(1);
    }

    /** The detail carries the lab while labs are on; while they are off the lab's challenge is not found at all. */
    @Test void theChallengeDetailCarriesTheLabIdOnlyWhileLabsAreOn() {
        var member = member();
        assertThat(ctf.challenge(member.getStudentId(), CHALLENGE).labId()).isEqualTo("sample");
        var ctfOff = new CtfService(catalog, jdbc, members, permissions, clock, labCatalog, new CtfLabService(false, 8, labCatalog, flags, labd, jdbc, transactions, clock));
        assertThatThrownBy(() -> ctfOff.challenge(member.getStudentId(), CHALLENGE))
                .isInstanceOfSatisfying(ResponseStatusException.class, refused -> assertThat(refused.getStatusCode().value()).isEqualTo(404));
    }

    private int solves(Member member) {
        return jdbc.sql("SELECT COUNT(*) FROM ctf_solves WHERE student_id = :studentId").param("studentId", member.getStudentId())
                .query(Integer.class).single();
    }

    private com.coms.backend.dto.CtfDto.CtfVerdict submit(Member member, String flag) {
        return ctf.submit(member.getStudentId(), CHALLENGE, new CtfSubmission(flag));
    }

    private Member member() {
        String studentId = "20992" + String.format("%05d", NEXT_MEMBER.incrementAndGet());
        Member member = new Member();
        member.setStudentId(studentId);
        member.setName("가상 회원");
        member.setEmail(studentId + "@example.invalid");
        member.setPassword("unused");
        member.setRole(Member.Role.ASSOCIATE);
        return members.saveAndFlush(member);
    }
}
