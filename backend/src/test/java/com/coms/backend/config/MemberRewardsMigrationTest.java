package com.coms.backend.config;

import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.jdbc.datasource.SingleConnectionDataSource;

import java.nio.file.Files;
import java.nio.file.Path;
import java.sql.DriverManager;
import java.sql.SQLException;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** V157 on H2: the wider links column, the background default, and what removing a member or a reward takes along. */
class MemberRewardsMigrationTest {
    @TempDir Path migrations;

    @Test void rewardsHangOffTheMemberAndTheRewardAndKeepTheirChecks() throws Exception {
        String url = "jdbc:h2:mem:member-rewards-migration;MODE=PostgreSQL;DB_CLOSE_DELAY=-1";
        for (String file : new String[]{"V1__init_schema.sql", "V142__member_profiles.sql", "V157__member_rewards.sql"}) {
            try (var source = getClass().getResourceAsStream("/db/migration/" + file)) {
                assertThat(source).isNotNull();
                Files.write(migrations.resolve(file), source.readAllBytes());
            }
        }
        try (var connection = DriverManager.getConnection(url, "sa", ""); var sql = connection.createStatement()) {
            // One session for the migration and the checks: H2 cannot evaluate a string CHECK made in a session that has closed.
            assertThat(Flyway.configure().dataSource(new SingleConnectionDataSource(connection, true)).locations("filesystem:" + migrations)
                    .load().migrate().success).isTrue();
            sql.execute("INSERT INTO members (student_id,name,email,password) VALUES ('student','이름','student@example.com','test')");
            sql.execute("INSERT INTO member_profiles (student_id, links) VALUES ('student', '" + "x".repeat(2400) + "')");
            try (var rows = sql.executeQuery("SELECT background FROM member_profiles")) {
                assertThat(rows.next()).isTrue();
                assertThat(rows.getString(1)).isEqualTo("bg:plain");
            }
            sql.execute("INSERT INTO member_avatars (student_id, small_name, large_name, updated_at) VALUES ('student','a.jpg','b.jpg',CURRENT_TIMESTAMP)");
            sql.execute("INSERT INTO custom_rewards (type,name,rarity,art_key,created_at) VALUES ('BADGE','금상','EPIC','badge:contest:gold',CURRENT_TIMESTAMP)");
            assertThatThrownBy(() -> sql.execute("INSERT INTO custom_rewards (type,name,rarity,art_key,created_at) VALUES ('TITLE','x','EPIC','x',CURRENT_TIMESTAMP)"))
                    .isInstanceOf(SQLException.class);
            assertThatThrownBy(() -> sql.execute("INSERT INTO custom_rewards (type,name,rarity,art_key,created_at) VALUES ('BADGE','x','MYTHIC','x',CURRENT_TIMESTAMP)"))
                    .isInstanceOf(SQLException.class);
            String grant = "INSERT INTO reward_grants (reward_id,student_id,granted_at) SELECT id,'student',CURRENT_TIMESTAMP FROM custom_rewards";
            sql.execute(grant);
            assertThatThrownBy(() -> sql.execute(grant)).isInstanceOf(SQLException.class);
            assertThatThrownBy(() -> sql.execute("INSERT INTO reward_grants (reward_id,student_id,granted_at) SELECT id,'nobody',CURRENT_TIMESTAMP FROM custom_rewards"))
                    .isInstanceOf(SQLException.class);

            sql.execute("DELETE FROM members WHERE student_id='student'");
            for (String table : new String[]{"member_profiles", "member_avatars", "reward_grants"}) {
                try (var rows = sql.executeQuery("SELECT COUNT(*) FROM " + table)) {
                    assertThat(rows.next()).isTrue();
                    assertThat(rows.getInt(1)).as(table).isZero();
                }
            }
            try (var rows = sql.executeQuery("SELECT COUNT(*) FROM custom_rewards")) {
                assertThat(rows.next()).isTrue();
                assertThat(rows.getInt(1)).isEqualTo(1);
            }
        }
    }
}
