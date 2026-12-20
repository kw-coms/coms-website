package com.coms.backend.service;

import com.coms.backend.repository.AuditLogRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;

import static org.assertj.core.api.Assertions.assertThat;

@SpringBootTest(properties = {
        "jwt.secret=test-secret-key-with-at-least-32-chars",
        "spring.datasource.url=jdbc:h2:mem:audit-log-service-test;MODE=PostgreSQL;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1"
})
class AuditLogServiceTest {
    @Autowired
    private AuditLogService auditLogService;

    @Autowired
    private AuditLogRepository auditLogRepository;

    @BeforeEach
    void setUp() {
        auditLogRepository.deleteAll();
    }

    @Test
    void recentUsesRequestedLimitSoAdminsCanInspectMoreThanDefaultWindow() {
        for (int i = 0; i < 350; i++) {
            auditLogService.record("admin", "ACTION_" + i, "TEST", String.valueOf(i), "detail=" + i, "127.0.0.1");
        }

        assertThat(auditLogService.recent(300)).hasSize(300);
        assertThat(auditLogService.recent(350)).hasSize(350);
    }

    @Test
    void recentCapsLargeRequestsAtOperationalMaximum() {
        for (int i = 0; i < 2105; i++) {
            auditLogService.record("admin", "ACTION_" + i, "TEST", String.valueOf(i), null, null);
        }

        assertThat(auditLogService.recent(9999)).hasSize(2000);
    }

    @Test
    void loginAttemptsListNewestFirstAndFilterFailures() {
        auditLogService.record("2026000001", "LOGIN_SUCCESS", "AUTH", null, null, "10.0.0.1");
        auditLogService.record("2026000001", "LOGIN_FAILURE", "AUTH", null, "bad_credentials", "10.0.0.2");
        auditLogService.record("2026000001", "ADMIN_CACHE_CLEAR", "CACHE", null, null, null);
        auditLogService.record(null, "LOGIN_FAILURE", "AUTH", null, "identifier=20****", "10.0.0.2");

        var all = auditLogService.loginAttempts(false, 0, 10);
        assertThat(all.getTotalElements()).isEqualTo(3);
        assertThat(all.getContent()).extracting(r -> r.success()).containsExactly(false, false, true);
        assertThat(all.getContent().get(0).reason()).isEqualTo("identifier=20****");
        assertThat(all.getContent().get(2).reason()).isNull();

        var failures = auditLogService.loginAttempts(true, 0, 1);
        assertThat(failures.getTotalElements()).isEqualTo(2);
        assertThat(failures.getContent()).hasSize(1);
    }

    @Test
    void loginAttemptSummaryCountsRecentFailuresPerAccountAndIp() {
        auditLogService.record("2026000001", "LOGIN_FAILURE", "AUTH", null, "bad_credentials", "10.0.0.2");
        auditLogService.record("2026000001", "LOGIN_FAILURE", "AUTH", null, "bad_credentials", "10.0.0.2");
        auditLogService.record(null, "LOGIN_FAILURE", "AUTH", null, "identifier=20****", "10.0.0.3");
        auditLogService.record("2026000001", "LOGIN_SUCCESS", "AUTH", null, null, "10.0.0.2");

        var summary = auditLogService.loginAttemptSummary();
        assertThat(summary.failuresLast24h()).isEqualTo(3);
        assertThat(summary.topAccounts()).extracting(c -> c.key(), c -> c.count())
                .containsExactly(org.assertj.core.groups.Tuple.tuple("2026000001", 2L), org.assertj.core.groups.Tuple.tuple("identifier=20****", 1L));
        assertThat(summary.topIps()).extracting(c -> c.key(), c -> c.count())
                .containsExactly(org.assertj.core.groups.Tuple.tuple("10.0.0.2", 2L), org.assertj.core.groups.Tuple.tuple("10.0.0.3", 1L));
    }
}
