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

class StudyCourseProgressMigrationTest {
    @TempDir Path migrations;

    @Test void progressIsUniqueAndRemovedWithMember() throws Exception {
        String url = "jdbc:h2:mem:study-course-migration;MODE=PostgreSQL;DB_CLOSE_DELAY=-1";
        for (String file : new String[]{"V1__init_schema.sql", "V137__study_course_progress.sql"}) {
            try (var source = getClass().getResourceAsStream("/db/migration/" + file)) {
                assertThat(source).isNotNull();
                Files.write(migrations.resolve(file), source.readAllBytes());
            }
        }
        assertThat(Flyway.configure().dataSource(url, "sa", "").locations("filesystem:" + migrations)
                .load().migrate().success).isTrue();
        try (var connection = DriverManager.getConnection(url, "sa", ""); var sql = connection.createStatement()) {
            sql.execute("INSERT INTO members (student_id,name,email,password) VALUES ('student','이름','student@example.com','test')");
            String insert = "INSERT INTO study_course_progress (student_id,course_id,item_type,item_id,completed_at) VALUES ('student','sql','CHAPTER','start',CURRENT_TIMESTAMP)";
            sql.execute(insert);
            assertThatThrownBy(() -> sql.execute(insert)).isInstanceOf(SQLException.class);
            sql.execute("DELETE FROM members WHERE student_id='student'");
            try (var rows = sql.executeQuery("SELECT COUNT(*) FROM study_course_progress")) {
                assertThat(rows.next()).isTrue();
                assertThat(rows.getInt(1)).isZero();
            }
        }
    }
}
