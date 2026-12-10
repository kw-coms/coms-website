package com.coms.backend.controller;

import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

/** V165 on a real PostgreSQL schema: a signup still at the code step is dropped, one waiting for the 회장 is kept. */
@EnabledIfEnvironmentVariable(named = "COMS_PG_TEST_URL", matches = ".+")
class PostgresPendingSignupAttemptTokenMigrationTest {
    @Test
    void tokenlessCodeStepSignupIsDroppedAndWaitingSignupIsKept() {
        var data = new DriverManagerDataSource(System.getenv("COMS_PG_TEST_URL"), System.getenv("COMS_PG_TEST_USER"), System.getenv("COMS_PG_TEST_PASSWORD"));
        var flyway = Flyway.configure().dataSource(data).locations("classpath:db/migration").cleanDisabled(false).load();
        flyway.clean();
        assertThat(Flyway.configure().dataSource(data).locations("classpath:db/migration").target("164").load().migrate().success).isTrue();
        var jdbc = new JdbcTemplate(data);
        jdbc.update("INSERT INTO eligible_members(student_id,name) VALUES ('2026009901','홍길동')");
        Long rosterId = jdbc.queryForObject("SELECT id FROM eligible_members WHERE student_id = '2026009901'", Long.class);
        String insert = "INSERT INTO pending_signups(id,eligible_member_id,student_id,email,password_hash,verification_code_hash,"
                + "code_expires_at,expires_at,name,signup_type,initial_role,approval_requested_at) "
                + "VALUES (gen_random_uuid(),?,'2026009901',?,'x','x',now() + interval '10 minutes',now() + interval '24 hours','홍길동','CURRENT','USER',?)";
        jdbc.update(insert, rosterId, "code-step@example.com", null);
        jdbc.update(insert, rosterId, "waiting@example.com", java.sql.Timestamp.valueOf(java.time.LocalDateTime.now()));

        assertThat(flyway.migrate().success).isTrue();

        List<String> left = jdbc.queryForList("SELECT email FROM pending_signups", String.class);
        assertThat(left).containsExactly("waiting@example.com");
        assertThat(jdbc.queryForObject("SELECT attempt_token_hash FROM pending_signups", String.class)).isNull();
    }
}
