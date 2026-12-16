package com.coms.backend.config;

import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.jdbc.datasource.SingleConnectionDataSource;

import java.nio.file.Files;
import java.nio.file.Path;
import java.sql.SQLException;
import java.sql.Statement;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** V170 to V172 through Flyway on H2; PostgresProductionSchemaTest runs the same rules on PostgreSQL. */
class CtfLabInstanceMigrationTest {
    @TempDir Path migrations;

    @Test void oneRunningInstancePerMemberAndRowsGoWithTheMember() throws Exception {
        String url = "jdbc:h2:mem:ctf-lab-migration;MODE=PostgreSQL;DB_CLOSE_DELAY=-1";
        for (String file : new String[]{"V1__init_schema.sql", "V170__ctf_lab_instances.sql", "V171__seed_ctf_lab_start_lock.sql", "V172__ctf_lab_instance_starting.sql"}) {
            try (var source = getClass().getResourceAsStream("/db/migration/" + file)) {
                assertThat(source).isNotNull();
                Files.write(migrations.resolve(file), source.readAllBytes());
            }
        }
        // One session for the migration and the checks: H2 2.4 binds a string CHECK added by ALTER TABLE (V172, like
        // V155) to the session that ran it, and fails every insert once that session is closed. PostgreSQL does not.
        var single = new SingleConnectionDataSource(url, "sa", "", true);
        assertThat(Flyway.configure().dataSource(single).locations("filesystem:" + migrations)
                .load().migrate().success).isTrue();
        try (single; var connection = single.getConnection(); var sql = connection.createStatement()) {
            sql.execute("INSERT INTO members (student_id,name,email,password) VALUES ('student','이름','student@example.com','test')");
            long member = single(sql, "SELECT id FROM members WHERE student_id = 'student'");
            String insert = "INSERT INTO ctf_lab_instance (id,member_id,lab_id,state,running_member_id,created_at,expires_at,last_seen_at) "
                    + "VALUES ('%s',%d,'sample','%s',%s,TIMESTAMP '2026-12-16 10:00:00',TIMESTAMP '2026-12-16 11:00:00',TIMESTAMP '2026-12-16 10:00:00')";
            sql.execute(insert.formatted("00000000000000a1", member, "running", member));
            // a second running instance for the same member
            assertThatThrownBy(() -> sql.execute(insert.formatted("00000000000000a2", member, "running", member))).isInstanceOf(SQLException.class);
            // running without its slot, stopped with one, the slot of another member, an unknown state
            assertThatThrownBy(() -> sql.execute(insert.formatted("00000000000000a3", member, "running", "NULL"))).isInstanceOf(SQLException.class);
            assertThatThrownBy(() -> sql.execute(insert.formatted("00000000000000a4", member, "stopped", member))).isInstanceOf(SQLException.class);
            assertThatThrownBy(() -> sql.execute(insert.formatted("00000000000000a5", member, "running", member + 1))).isInstanceOf(SQLException.class);
            assertThatThrownBy(() -> sql.execute(insert.formatted("00000000000000a6", member, "starting", "NULL"))).isInstanceOf(SQLException.class);
            assertThatThrownBy(() -> sql.execute(insert.formatted("00000000000000a7", member, "paused", "NULL"))).isInstanceOf(SQLException.class);
            // V172: a starting instance holds the member's one slot, like a running one.
            assertThatThrownBy(() -> sql.execute(insert.formatted("00000000000000a8", member, "starting", member))).isInstanceOf(SQLException.class);
            sql.execute("UPDATE ctf_lab_instance SET state = 'stopped', running_member_id = NULL WHERE id = '00000000000000a1'");
            sql.execute(insert.formatted("00000000000000a9", member, "starting", member));
            assertThatThrownBy(() -> sql.execute(insert.formatted("00000000000000aa", member, "running", member))).isInstanceOf(SQLException.class);
            sql.execute("UPDATE ctf_lab_instance SET state = 'running' WHERE id = '00000000000000a9'");
            // stopped instances are history: any number of them
            sql.execute(insert.formatted("00000000000000b1", member, "stopped", "NULL"));
            sql.execute(insert.formatted("00000000000000b2", member, "stopped", "NULL"));
            assertThat(single(sql, "SELECT COUNT(*) FROM ctf_lab_start_lock WHERE id = 1")).isEqualTo(1);
            sql.execute("DELETE FROM members WHERE student_id = 'student'");
            assertThat(single(sql, "SELECT COUNT(*) FROM ctf_lab_instance")).isZero();
        }
    }

    private static long single(Statement sql, String query) throws SQLException {
        try (var rows = sql.executeQuery(query)) {
            assertThat(rows.next()).isTrue();
            return rows.getLong(1);
        }
    }
}
