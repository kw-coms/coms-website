package com.coms.backend.controller;

import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** V158 on a real PostgreSQL schema: the wider links column, the row checks, and what removing a member or reward takes along. */
@EnabledIfEnvironmentVariable(named = "COMS_PG_TEST_URL", matches = ".+")
class PostgresMemberRewardsMigrationTest {
    @Test
    void rewardsHangOffTheMemberAndTheRewardAndKeepTheirChecks() {
        var data = new DriverManagerDataSource(System.getenv("COMS_PG_TEST_URL"), System.getenv("COMS_PG_TEST_USER"), System.getenv("COMS_PG_TEST_PASSWORD"));
        var flyway = Flyway.configure().dataSource(data).locations("classpath:db/migration").cleanDisabled(false).load();
        flyway.clean();
        assertThat(flyway.migrate().success).isTrue();
        var jdbc = new JdbcTemplate(data);

        jdbc.update("INSERT INTO members(student_id,name,email,password,role,email_verified,created_at,profile_id) VALUES ('2026000998','보상','reward@example.com','x','USER',TRUE,now(),'t3st4bcdej')");
        jdbc.update("INSERT INTO member_profiles(student_id, links) VALUES ('2026000998', ?)", "x".repeat(2400));
        assertThat(jdbc.queryForObject("SELECT background FROM member_profiles WHERE student_id = '2026000998'", String.class)).isEqualTo("bg:plain");
        jdbc.update("INSERT INTO member_avatars(student_id,small_name,large_name,updated_at) VALUES ('2026000998','a.jpg','b.jpg',now())");
        assertThatThrownBy(() -> jdbc.update("INSERT INTO custom_rewards(type,name,rarity,art_key,created_at) VALUES ('TITLE','x','EPIC','x',now())"))
                .hasMessageContaining("custom_rewards_type_check");
        assertThatThrownBy(() -> jdbc.update("INSERT INTO custom_rewards(type,name,rarity,art_key,created_at) VALUES ('BADGE','x','MYTHIC','x',now())"))
                .hasMessageContaining("custom_rewards_rarity_check");
        Long reward = jdbc.queryForObject("INSERT INTO custom_rewards(type,name,rarity,art_key,created_at) VALUES ('BADGE','금상','EPIC','badge:contest:gold',now()) RETURNING id", Long.class);
        jdbc.update("INSERT INTO reward_grants(reward_id,student_id,granted_at) VALUES (?, '2026000998', now())", reward);
        assertThatThrownBy(() -> jdbc.update("INSERT INTO reward_grants(reward_id,student_id,granted_at) VALUES (?, '2026000998', now())", reward))
                .hasMessageContaining("uk_reward_grants_member");

        jdbc.update("DELETE FROM members WHERE student_id = '2026000998'");
        for (String table : new String[]{"member_profiles", "member_avatars", "reward_grants"})
            assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM " + table, Integer.class)).as(table).isZero();
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM custom_rewards", Integer.class)).isEqualTo(1);

        jdbc.update("INSERT INTO members(student_id,name,email,password,role,email_verified,created_at,profile_id) VALUES ('2026000997','보상2','reward2@example.com','x','USER',TRUE,now(),'t3st4bcdek')");
        jdbc.update("INSERT INTO reward_grants(reward_id,student_id,granted_at) VALUES (?, '2026000997', now())", reward);
        jdbc.update("DELETE FROM custom_rewards WHERE id = ?", reward);
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM reward_grants", Integer.class)).isZero();
    }
}
