package com.coms.backend.config;

import com.coms.backend.domain.ProfileIds;
import db.migration.V167__member_profile_id;
import org.flywaydb.core.api.migration.Context;
import org.junit.jupiter.api.Test;

import java.sql.DriverManager;
import java.sql.SQLException;
import java.util.HashSet;
import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class MemberProfileIdMigrationTest {
    @Test
    void everyExistingMemberGetsAUniqueRandomProfileIdAndTheColumnIsRequired() throws Exception {
        try (var db = DriverManager.getConnection("jdbc:h2:mem:member-profile-id;MODE=PostgreSQL");
             var statement = db.createStatement()) {
            statement.execute("CREATE TABLE members (id BIGINT PRIMARY KEY, student_id VARCHAR(50) NOT NULL)");
            for (int i = 1; i <= 200; i++) statement.execute("INSERT INTO members VALUES (" + i + ", '20261208" + i + "')");
            Context context = mock(Context.class);
            when(context.getConnection()).thenReturn(db);

            new V167__member_profile_id().migrate(context);

            Set<String> ids = new HashSet<>();
            try (var rows = statement.executeQuery("SELECT student_id, profile_id FROM members")) {
                while (rows.next()) {
                    String id = rows.getString(2);
                    assertThat(ProfileIds.isValid(id)).isTrue();
                    assertThat(id).doesNotContain(rows.getString(1));
                    ids.add(id);
                }
            }
            assertThat(ids).hasSize(200);
            assertThrows(SQLException.class, () -> statement.execute("INSERT INTO members (id, student_id) VALUES (999, 'x')"));
            assertThrows(SQLException.class, () -> statement.execute("INSERT INTO members VALUES (1000, 'y', '" + ids.iterator().next() + "')"));
        }
    }
}
