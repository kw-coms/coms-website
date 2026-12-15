package com.coms.backend.service.opportunity;

import static org.assertj.core.api.Assertions.assertThat;

import java.sql.Connection;
import java.sql.DriverManager;
import org.junit.jupiter.api.Test;
import org.springframework.core.io.ClassPathResource;
import org.springframework.jdbc.datasource.init.ScriptUtils;

class OpportunityApprovalMarkMigrationTest {
    private static final String MIGRATION = "db/migration/V168__opportunity_unmark_approved_copies.sql";

    @Test
    void clearsTheHandEditMarkFromApprovedCopiesAndLeavesEverythingElse() throws Exception {
        try (var connection = DriverManager.getConnection("jdbc:h2:mem:opportunity-approval-mark;MODE=PostgreSQL", "sa", "")) {
            ScriptUtils.executeSqlScript(connection, new ClassPathResource("db/migration/V121__external_opportunities.sql"));
            String approved = "{\"title\":\"승인한 공고\",\"eventStart\":null,\"manual\":true}";
            String unmarked = "{\"title\":\"승인한 공고\",\"eventStart\":null}";
            String changed = "{\"title\":\"바뀐 원문\",\"eventStart\":\"2027-01-01\"}";
            String collected = "{\"title\":\"수집한 공고\",\"eventStart\":null}";
            insert(connection, 1, approved, approved, "PUBLISHED");
            insert(connection, 2, changed, approved, "PENDING");
            insert(connection, 3, collected, collected, "PUBLISHED");
            insert(connection, 4, collected, null, "PENDING");
            insert(connection, 5, approved, null, "IGNORED");
            insert(connection, 96, approved, approved, "PUBLISHED");
            insert(connection, 7, approved, approved, "PUBLISHED");
            try (var ai = connection.prepareStatement("UPDATE external_opportunities SET ai_assisted = TRUE WHERE id = 7")) {
                ai.executeUpdate();
            }

            for (int run = 0; run < 2; run++) {
                ScriptUtils.executeSqlScript(connection, new ClassPathResource(MIGRATION));
                assertRow(connection, 1, unmarked, unmarked, "PUBLISHED");
                assertRow(connection, 2, changed, unmarked, "PENDING");
                assertRow(connection, 3, collected, collected, "PUBLISHED");
                assertRow(connection, 4, collected, null, "PENDING");
                assertRow(connection, 5, unmarked, null, "IGNORED");
                assertRow(connection, 96, approved, approved, "PUBLISHED");
                assertRow(connection, 7, approved, approved, "PUBLISHED");
            }
            // The rewritten JSON still reads back as the store's record.
            var mapper = new com.fasterxml.jackson.databind.ObjectMapper();
            var collectedCopy = "{\"category\":\"CONTEST\",\"title\":\"예제\",\"sourceName\":\"Dev-Event\","
                    + "\"sourceUrl\":\"https://example.com/e\",\"applicationStart\":null,\"applicationEnd\":\"2027-01-01\","
                    + "\"eventStart\":null,\"eventEnd\":null,\"manual\":true}";
            insert(connection, 6, collectedCopy, collectedCopy, "PUBLISHED");
            ScriptUtils.executeSqlScript(connection, new ClassPathResource(MIGRATION));
            try (var select = connection.prepareStatement("SELECT published_json FROM external_opportunities WHERE id = 6");
                 var rows = select.executeQuery()) {
                assertThat(rows.next()).isTrue();
                var content = mapper.readValue(rows.getString(1), OpportunityStore.Content.class);
                assertThat(content.manual()).isFalse();
                assertThat(content.applicationEnd()).isEqualTo("2027-01-01");
            }
        }
    }

    private static void insert(Connection connection, int id, String draft, String published, String status) throws Exception {
        try (var insert = connection.prepareStatement("""
                INSERT INTO external_opportunities
                    (id,source_key,external_id,source_fingerprint,draft_json,published_json,published_at,collected_at,status)
                VALUES (?,'dev-event',?,?,?,?,?,CURRENT_TIMESTAMP,?)
                """)) {
            insert.setInt(1, id);
            insert.setString(2, "event-" + id);
            insert.setString(3, "0".repeat(64));
            insert.setString(4, draft);
            insert.setString(5, published);
            insert.setObject(6, published == null ? null : java.time.OffsetDateTime.now());
            insert.setString(7, status);
            assertThat(insert.executeUpdate()).isEqualTo(1);
        }
    }

    private static void assertRow(Connection connection, int id, String draft, String published, String status) throws Exception {
        try (var select = connection.prepareStatement("SELECT draft_json,published_json,status FROM external_opportunities WHERE id=?")) {
            select.setInt(1, id);
            try (var rows = select.executeQuery()) {
                assertThat(rows.next()).isTrue();
                assertThat(rows.getString("draft_json")).isEqualTo(draft);
                assertThat(rows.getString("published_json")).isEqualTo(published);
                assertThat(rows.getString("status")).isEqualTo(status);
            }
        }
    }
}
