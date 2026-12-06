package com.coms.backend.service.opportunity;

import org.junit.jupiter.api.Test;
import org.springframework.core.io.ClassPathResource;
import org.springframework.jdbc.datasource.init.ScriptUtils;

import java.sql.DriverManager;

import static org.assertj.core.api.Assertions.assertThat;

class OpportunityDateCorrectionMigrationTest {
    private static final String MIGRATION = "db/migration/V138__verified_opportunity_event_dates.sql";

    @Test
    void correctsOnlyTheTwoConfirmedPublishedRecordsAndPreservesReviewState() throws Exception {
        try (var connection = DriverManager.getConnection("jdbc:h2:mem:verified-opportunity-dates;MODE=PostgreSQL", "sa", "")) {
            ScriptUtils.executeSqlScript(connection, new ClassPathResource("db/migration/V121__external_opportunities.sql"));
            String moducon = "{\"title\":\"모두콘 2026: Deeper in AI\",\"sourceUrl\":\"https://service.modulabs.co.kr/r/moducon-github\",\"eventStart\":null,\"eventEnd\":null,\"manual\":true}";
            String seoul = "{\"title\":\"2026 서울 야간경제 활성화 해커톤 (Dopamine Seoul 24)\",\"sourceUrl\":\"https://aifactory.space/ko/competitions/9320\",\"eventStart\":null,\"eventEnd\":null,\"manual\":true}";
            String edited = moducon.replace("\"eventStart\":null", "\"eventStart\":\"2026-12-13\"");
            insert(connection, 96, "dev-event", moducon);
            insert(connection, 99, "dev-event", seoul);
            insert(connection, 97, "dev-event", moducon);
            insert(connection, 98, "other-source", seoul);
            insert(connection, 100, "dev-event", edited);

            ScriptUtils.executeSqlScript(connection, new ClassPathResource(MIGRATION));
            assertRecord(connection, 96, "2026-12-12T10:00", "2026-12-12T18:00", 1);
            assertRecord(connection, 99, "2026-12-18", "2026-12-19", 1);
            assertRecord(connection, 97, null, null, 0);
            assertRecord(connection, 98, null, null, 0);
            assertRecord(connection, 100, "2026-12-13", null, 0);
            ScriptUtils.executeSqlScript(connection, new ClassPathResource(MIGRATION));
            assertRecord(connection, 96, "2026-12-12T10:00", "2026-12-12T18:00", 1);
            assertRecord(connection, 99, "2026-12-18", "2026-12-19", 1);
        }
    }

    private static void insert(java.sql.Connection connection, int id, String source, String json) throws Exception {
        try (var insert = connection.prepareStatement("""
                INSERT INTO external_opportunities
                    (id,source_key,external_id,source_fingerprint,draft_json,published_json,published_at,collected_at,status)
                VALUES (?,?,?,?,?,?,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP,'PUBLISHED')
                """)) {
            insert.setInt(1, id);
            insert.setString(2, source);
            insert.setString(3, "event-" + id);
            insert.setString(4, "0".repeat(64));
            insert.setString(5, json);
            insert.setString(6, json);
            assertThat(insert.executeUpdate()).isEqualTo(1);
        }
    }

    private static void assertRecord(java.sql.Connection connection, int id, String start, String end, int version) throws Exception {
        try (var select = connection.prepareStatement("SELECT draft_json,published_json,version FROM external_opportunities WHERE id=?")) {
            select.setInt(1, id);
            try (var rows = select.executeQuery()) {
                assertThat(rows.next()).isTrue();
                assertThat(rows.getString("published_json")).contains("\"eventStart\":" + (start == null ? "null" : "\"" + start + "\""));
                assertThat(rows.getString("published_json")).contains("\"eventEnd\":" + (end == null ? "null" : "\"" + end + "\""));
                assertThat(rows.getString("draft_json")).isEqualTo(rows.getString("published_json"));
                assertThat(rows.getString("published_json")).contains("\"manual\":true");
                assertThat(rows.getInt("version")).isEqualTo(version);
            }
        }
    }
}
