package com.coms.backend.controller;

import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** V156 on a real PostgreSQL schema: the row checks, the team cascade, and what member removal does to records. */
@EnabledIfEnvironmentVariable(named = "COMS_PG_TEST_URL", matches = ".+")
class PostgresClubRecordsMigrationTest {
    @Test
    void migrationRejectsBadRowsAndKeepsTheRecordWhenAMemberGoes() {
        var data = new DriverManagerDataSource(System.getenv("COMS_PG_TEST_URL"), System.getenv("COMS_PG_TEST_USER"), System.getenv("COMS_PG_TEST_PASSWORD"));
        var flyway = Flyway.configure().dataSource(data).locations("classpath:db/migration").cleanDisabled(false).load();
        flyway.clean();
        assertThat(flyway.migrate().success).isTrue();
        var jdbc = new JdbcTemplate(data);

        String insert = "INSERT INTO club_records(title,category,awarded_on,award,medal,status,created_at,updated_at) VALUES ('UCPC',?,DATE '2026-08-20','은상',?,?,now(),now())";
        assertThatThrownBy(() -> jdbc.update(insert, "CHESS", "NONE", "APPROVED")).hasMessageContaining("ck_club_records_category");
        assertThatThrownBy(() -> jdbc.update(insert, "ALGORITHM", "PLATINUM", "APPROVED")).hasMessageContaining("ck_club_records_medal");
        assertThatThrownBy(() -> jdbc.update(insert, "ALGORITHM", "NONE", "DONE")).hasMessageContaining("ck_club_records_status");

        jdbc.update("INSERT INTO members(student_id,name,email,password,role,email_verified,created_at,profile_id) VALUES ('2026000998','탈퇴예정','gone2@example.com','x','USER',TRUE,now(),'t3st4bcdeh')");
        Long memberId = jdbc.queryForObject("SELECT id FROM members WHERE student_id = '2026000998'", Long.class);
        jdbc.update(insert, "ALGORITHM", "SILVER", "APPROVED");
        Long recordId = jdbc.queryForObject("SELECT id FROM club_records", Long.class);
        jdbc.update("INSERT INTO club_record_members(record_id,member_id,display_name,position) VALUES (?,?,'탈퇴예정',0)", recordId, memberId);
        jdbc.update("INSERT INTO club_cohorts(generation,updated_at) VALUES ('60',now())");
        assertThatThrownBy(() -> jdbc.update("INSERT INTO club_cohorts(generation,updated_at) VALUES ('60',now())")).hasMessageContaining("uk_club_cohorts_generation");

        // Deleting the account leaves the record and the team row, with the link cleared.
        jdbc.update("DELETE FROM members WHERE id = ?", memberId);
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM club_records", Integer.class)).isEqualTo(1);
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM club_record_members WHERE member_id IS NULL", Integer.class)).isEqualTo(1);
        // Deleting the record takes its team rows with it.
        jdbc.update("DELETE FROM club_records WHERE id = ?", recordId);
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM club_record_members", Integer.class)).isZero();
    }
}
