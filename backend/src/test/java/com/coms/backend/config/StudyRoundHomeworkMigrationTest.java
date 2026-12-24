package com.coms.backend.config;

import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.junit.jupiter.api.io.TempDir;

import java.nio.file.Files;
import java.nio.file.Path;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.SQLException;
import java.sql.Statement;
import java.util.UUID;

import static org.assertj.core.api.Assertions.*;

/** V176 on a database that already holds rounds, one of them made from a confirmed meeting. */
class StudyRoundHomeworkMigrationTest {
    @TempDir Path before;
    @TempDir Path after;
    @TempDir Path data;

    @Test void v176KeepsExistingRoundsAndCopiesTheConfirmedMeetingOnH2() throws Exception {
        // A file, not memory: H2 ties V153's CHECK to the connection that made it, so the database has to be reopened before a row is added.
        String url = "jdbc:h2:file:" + data.resolve("rounds") + ";MODE=PostgreSQL";
        String[] old = {"V96__meeting_polls.sql", "V97__attendance.sql", "V129__study_groups.sql", "V130__study_sessions_attendance.sql", "V153__group_custom_poll.sql"};
        for (String file : old) {
            copy(file, before);
            copy(file, after);
        }
        copy("V176__study_round_homework.sql", after);
        Flyway.configure().dataSource(url, "sa", "").locations("filesystem:" + before).load().migrate();
        try (var connection = DriverManager.getConnection(url, "sa", ""); var sql = connection.createStatement()) {
            sql.execute("CREATE TABLE members (student_id VARCHAR(255) PRIMARY KEY)");
            sql.execute("INSERT INTO members (student_id) VALUES ('member'),('leaver')");
            seed(sql);
            assertThat(Flyway.configure().dataSource(url, "sa", "").locations("filesystem:" + after).load().migrate().success).isTrue();
            check(sql);
        }
    }

    @Test @EnabledIfEnvironmentVariable(named = "COMS_PG_TEST_URL", matches = ".+")
    void v176KeepsExistingRoundsAndCopiesTheConfirmedMeetingOnPostgres() throws Exception {
        String url = System.getenv("COMS_PG_TEST_URL");
        String user = System.getenv().getOrDefault("COMS_PG_TEST_USER", "postgres");
        String password = System.getenv().getOrDefault("COMS_PG_TEST_PASSWORD", "postgres");
        String schema = "study_v176_" + UUID.randomUUID().toString().substring(0, 8);
        var flyway = Flyway.configure().dataSource(url, user, password).locations("classpath:db/migration").defaultSchema(schema).cleanDisabled(false);
        flyway.target("175").load().migrate();
        try (Connection connection = DriverManager.getConnection(url, user, password)) {
            connection.setSchema(schema);
            try (Statement sql = connection.createStatement()) {
                sql.execute("INSERT INTO members (student_id,name,email,password,profile_id) VALUES ('member','이름','member@example.com','test','p-member'),('leaver','이름','leaver@example.com','test','p-leaver')");
                seed(sql);
                assertThat(flyway.target("176").load().migrate().success).isTrue();
                check(sql);
            }
        } finally {
            flyway.load().clean();
        }
    }

    private void copy(String file, Path to) throws Exception {
        try (var source = getClass().getResourceAsStream("/db/migration/" + file)) {
            assertThat(source).isNotNull();
            Files.write(to.resolve(file), source.readAllBytes());
        }
    }

    private static void seed(Statement sql) throws SQLException {
        sql.execute("INSERT INTO study_groups (id,name,leader_student_id,term,status,created_by) VALUES (1,'자료구조','leader','2026 2학기','ACTIVE','leader')");
        sql.execute("INSERT INTO study_sessions (id,group_id,round_no,session_date,topic,notes,version) VALUES (1,1,1,DATE '2026-12-01','스택','실습',3),(2,1,2,DATE '2026-12-08','큐',NULL,0)");
        sql.execute("INSERT INTO group_events (group_id,title,starts_at,place,study_session_id) VALUES (1,'큐',TIMESTAMP '2026-12-08 09:05:00','공학관 101호',2)");
    }

    private static void check(Statement sql) throws SQLException {
        try (var rows = sql.executeQuery("SELECT topic,notes,version,start_time,place,homework,homework_due_at,homework_reminded_at FROM study_sessions ORDER BY id")) {
            assertThat(rows.next()).isTrue();
            assertThat(rows.getString("topic")).isEqualTo("스택");
            assertThat(rows.getString("notes")).isEqualTo("실습");
            assertThat(rows.getLong("version")).isEqualTo(3);
            for (String column : new String[]{"start_time", "place", "homework", "homework_due_at", "homework_reminded_at"}) assertThat(rows.getObject(column)).as(column).isNull();
            assertThat(rows.next()).isTrue();
            assertThat(rows.getString("start_time")).isEqualTo("09:05");
            assertThat(rows.getString("place")).isEqualTo("공학관 101호");
            assertThat(rows.getLong("version")).isZero();
        }
        sql.execute("INSERT INTO study_session_links (session_id,position,url) VALUES (1,0,'https://example.com')");
        sql.execute("INSERT INTO study_homework_submissions (session_id,student_id,done_at) VALUES (1,'member',CURRENT_TIMESTAMP)");
        assertThatThrownBy(() -> sql.execute("INSERT INTO study_homework_submissions (session_id,student_id,done_at) VALUES (1,'member',CURRENT_TIMESTAMP)")).isInstanceOf(SQLException.class);
        // An older server deletes the account without knowing this table.
        sql.execute("INSERT INTO study_homework_submissions (session_id,student_id,note,done_at) VALUES (2,'leaver','메모',CURRENT_TIMESTAMP)");
        sql.execute("DELETE FROM members WHERE student_id = 'leaver'");
        sql.execute("DELETE FROM study_sessions WHERE id = 1");
        for (String table : new String[]{"study_session_links", "study_homework_submissions"}) {
            try (var rows = sql.executeQuery("SELECT COUNT(*) FROM " + table)) {
                rows.next();
                assertThat(rows.getInt(1)).as(table).isZero();
            }
        }
    }
}
