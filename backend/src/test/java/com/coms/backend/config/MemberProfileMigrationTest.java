package com.coms.backend.config;

import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.nio.file.Files;
import java.nio.file.Path;
import java.sql.DriverManager;
import java.sql.SQLException;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class MemberProfileMigrationTest {
    @TempDir Path migrations;

    @Test void oneProfilePerMemberWithDefaultsAndRemovedWithTheMember() throws Exception {
        String url = "jdbc:h2:mem:member-profile-migration;MODE=PostgreSQL;DB_CLOSE_DELAY=-1";
        for (String file : new String[]{"V1__init_schema.sql", "V142__member_profiles.sql"}) {
            try (var source = getClass().getResourceAsStream("/db/migration/" + file)) {
                assertThat(source).isNotNull();
                Files.write(migrations.resolve(file), source.readAllBytes());
            }
        }
        assertThat(Flyway.configure().dataSource(url, "sa", "").locations("filesystem:" + migrations)
                .load().migrate().success).isTrue();
        try (var connection = DriverManager.getConnection(url, "sa", ""); var sql = connection.createStatement()) {
            sql.execute("INSERT INTO members (student_id,name,email,password) VALUES ('student','이름','student@example.com','test')");
            String insert = "INSERT INTO member_profiles (student_id) VALUES ('student')";
            sql.execute(insert);
            assertThatThrownBy(() -> sql.execute(insert)).isInstanceOf(SQLException.class);
            assertThatThrownBy(() -> sql.execute("INSERT INTO member_profiles (student_id) VALUES ('nobody')")).isInstanceOf(SQLException.class);
            try (var rows = sql.executeQuery("SELECT headline, color, links FROM member_profiles")) {
                assertThat(rows.next()).isTrue();
                assertThat(rows.getString(1)).isEmpty();
                assertThat(rows.getString(2)).isEqualTo("blue");
                assertThat(rows.getString(3)).isEqualTo("[]");
            }
            sql.execute("DELETE FROM members WHERE student_id='student'");
            try (var rows = sql.executeQuery("SELECT COUNT(*) FROM member_profiles")) {
                assertThat(rows.next()).isTrue();
                assertThat(rows.getInt(1)).isZero();
            }
        }
    }
}
