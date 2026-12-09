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

class GroupAlbumMigrationTest {
    @TempDir Path migrations;

    @Test void aGroupAlbumCannotBeTiedToAnActivityOrPublicAndItsGroupCannotBeDeleted() throws Exception {
        String url = "jdbc:h2:mem:group-album-migration;MODE=PostgreSQL;DB_CLOSE_DELAY=-1";
        for (String file : new String[]{"V1__init_schema.sql", "V129__study_groups.sql", "V152__event_albums.sql", "V159__group_albums.sql"}) {
            try (var source = getClass().getResourceAsStream("/db/migration/" + file)) {
                assertThat(source).isNotNull();
                Files.write(migrations.resolve(file), source.readAllBytes());
            }
        }
        assertThat(Flyway.configure().dataSource(url, "sa", "").locations("filesystem:" + migrations)
                .load().migrate().success).isTrue();
        try (var connection = DriverManager.getConnection(url, "sa", ""); var sql = connection.createStatement()) {
            sql.execute("INSERT INTO study_groups (id, name, leader_student_id, term, status, created_by) VALUES (1, '모임', 'x', '2026', 'ACTIVE', 'x')");
            sql.execute("INSERT INTO albums (title, is_public, study_group_id, created_at) VALUES ('ok', FALSE, 1, now())");
            assertThatThrownBy(() -> sql.execute("INSERT INTO albums (title, activity_id, study_group_id, created_at) VALUES ('a', 5, 1, now())"))
                    .isInstanceOf(SQLException.class);
            assertThatThrownBy(() -> sql.execute("INSERT INTO albums (title, is_public, study_group_id, created_at) VALUES ('b', TRUE, 1, now())"))
                    .isInstanceOf(SQLException.class);
            // no ON DELETE SET NULL / CASCADE: a group with albums cannot be removed
            assertThatThrownBy(() -> sql.execute("DELETE FROM study_groups WHERE id = 1")).isInstanceOf(SQLException.class);
        }
    }
}
