package com.coms.backend.config;

import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;

import javax.sql.DataSource;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * V157 on a real Postgres, built on top of the production schema as it was before (V154, the newest one before it): the
 * existing site_settings row must come out as ALWAYS_OPEN (or CLOSED when its status text says 마감/종료) so nothing changes on production, the
 * five default FAQ entries are seeded once, and re-running the script is harmless.
 */
@EnabledIfEnvironmentVariable(named = "COMS_PG_TEST_URL", matches = ".+")
class ContestsRecruitMigrationTest {

    @Test
    void existingSiteSettingsBecomeAlwaysOpenAndTheTablesEnforceTheirKeys() {
        DataSource dataSource = new DriverManagerDataSource(
                System.getenv("COMS_PG_TEST_URL"),
                System.getenv().getOrDefault("COMS_PG_TEST_USER", "postgres"),
                System.getenv().getOrDefault("COMS_PG_TEST_PASSWORD", "postgres"));
        Flyway before = Flyway.configure().dataSource(dataSource).locations("classpath:db/migration")
                .cleanDisabled(false).target("154").load();
        before.clean();
        before.migrate();
        JdbcTemplate jdbc = new JdbcTemplate(dataSource);
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM site_settings", Integer.class)).isEqualTo(1);

        assertThat(Flyway.configure().dataSource(dataSource).locations("classpath:db/migration").load().migrate().success).isTrue();

        assertThat(jdbc.queryForObject("SELECT recruit_mode FROM site_settings WHERE id = 1", String.class)).isEqualTo("ALWAYS_OPEN");
        assertThat(jdbc.queryForObject("SELECT recruit_apply_url FROM site_settings WHERE id = 1", String.class)).isEmpty();
        assertThat(jdbc.queryForObject("SELECT recruit_start_at FROM site_settings WHERE id = 1", java.sql.Timestamp.class)).isNull();
        assertThat(jdbc.queryForList("SELECT question FROM recruit_faq_items ORDER BY sort_order", String.class))
                .hasSize(5).first().asString().contains("누가 지원");

        jdbc.update("INSERT INTO recruit_alert_subscribers (email, unsubscribe_token, created_at) VALUES ('a@example.com', 'u1', now())");
        assertThatThrownBy(() -> jdbc.update("INSERT INTO recruit_alert_subscribers (email, unsubscribe_token, created_at) VALUES ('a@example.com', 'u2', now())"))
                .isInstanceOf(DuplicateKeyException.class);
        jdbc.update("INSERT INTO external_contests (source, external_id, title, start_at, end_at, url, category, fetched_at) "
                + "VALUES ('CODEFORCES', '1', 't', now(), now(), 'https://codeforces.com/contest/1', 'ALGORITHM', now())");
        assertThatThrownBy(() -> jdbc.update("INSERT INTO external_contests (source, external_id, title, start_at, end_at, url, category, fetched_at) "
                + "VALUES ('CODEFORCES', '1', 't', now(), now(), 'u', 'ALGORITHM', now())")).isInstanceOf(DuplicateKeyException.class);
    }

    @Test
    void aStatusTextThatMeansClosedBecomesClosed() {
        for (String[] c : new String[][] {{"모집 마감", "CLOSED"}, {"2026-2 모집 종료", "CLOSED"}, {"상시 모집 중", "ALWAYS_OPEN"}, {"모집 안내", "ALWAYS_OPEN"}}) {
            DataSource dataSource = new DriverManagerDataSource(
                    System.getenv("COMS_PG_TEST_URL"),
                    System.getenv().getOrDefault("COMS_PG_TEST_USER", "postgres"),
                    System.getenv().getOrDefault("COMS_PG_TEST_PASSWORD", "postgres"));
            Flyway before = Flyway.configure().dataSource(dataSource).locations("classpath:db/migration")
                    .cleanDisabled(false).target("154").load();
            before.clean();
            before.migrate();
            JdbcTemplate jdbc = new JdbcTemplate(dataSource);
            jdbc.update("UPDATE site_settings SET recruitment_status = ? WHERE id = 1", c[0]);
            assertThat(Flyway.configure().dataSource(dataSource).locations("classpath:db/migration").load().migrate().success).isTrue();
            assertThat(jdbc.queryForObject("SELECT recruit_mode FROM site_settings WHERE id = 1", String.class)).as(c[0]).isEqualTo(c[1]);
        }
    }
}
