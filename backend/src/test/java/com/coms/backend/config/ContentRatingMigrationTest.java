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

class ContentRatingMigrationTest {
    @TempDir Path migrations;

    @Test void ratingIsUniqueBoundedAndRemovedWithMember() throws Exception {
        String url = "jdbc:h2:mem:content-rating-migration;MODE=PostgreSQL;DB_CLOSE_DELAY=-1";
        for (String file : new String[]{"V1__init_schema.sql", "V161__content_ratings.sql"}) {
            try (var source = getClass().getResourceAsStream("/db/migration/" + file)) {
                assertThat(source).isNotNull();
                Files.write(migrations.resolve(file), source.readAllBytes());
            }
        }
        assertThat(Flyway.configure().dataSource(url, "sa", "").locations("filesystem:" + migrations)
                .load().migrate().success).isTrue();
        try (var connection = DriverManager.getConnection(url, "sa", ""); var sql = connection.createStatement()) {
            sql.execute("INSERT INTO members (student_id,name,email,password) VALUES ('student','이름','student@example.com','test')");
            String insert = "INSERT INTO content_ratings (student_id,target_kind,target_id,score) VALUES ('student','UNIT','sql',%d)";
            sql.execute(insert.formatted(7));
            assertThatThrownBy(() -> sql.execute(insert.formatted(8))).isInstanceOf(SQLException.class);
            sql.execute("INSERT INTO content_ratings (student_id,target_kind,target_id,score) VALUES ('student','UNIT','git',10)");
            assertThatThrownBy(() -> sql.execute(insert.formatted(0).replace("'sql'", "'c'"))).isInstanceOf(SQLException.class);
            assertThatThrownBy(() -> sql.execute(insert.formatted(11).replace("'sql'", "'c'"))).isInstanceOf(SQLException.class);
            sql.execute("DELETE FROM members WHERE student_id='student'");
            try (var rows = sql.executeQuery("SELECT COUNT(*) FROM content_ratings")) {
                assertThat(rows.next()).isTrue();
                assertThat(rows.getInt(1)).isZero();
            }
        }
    }
}
