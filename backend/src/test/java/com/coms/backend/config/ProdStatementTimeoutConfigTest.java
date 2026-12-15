package com.coms.backend.config;

import org.junit.jupiter.api.Test;
import org.springframework.core.io.ClassPathResource;
import org.springframework.core.io.support.PropertiesLoaderUtils;

import java.io.IOException;
import java.util.Properties;

import static org.assertj.core.api.Assertions.assertThat;

/** H2 has no statement_timeout, so the prod profile's setting is checked as configuration, not by running it. */
class ProdStatementTimeoutConfigTest {
    @Test
    void prodPoolSetsAFifteenSecondTimeoutAndFlywayDoesNotShareThePool() throws IOException {
        Properties prod = PropertiesLoaderUtils.loadProperties(new ClassPathResource("application-prod.properties"));
        assertThat(prod.getProperty("spring.datasource.hikari.connection-init-sql")).isEqualTo("SET statement_timeout = 15000");
        // A url of its own makes Boot give Flyway a separate datasource, so migrations are not cut off.
        assertThat(prod.getProperty("spring.flyway.url")).isEqualTo("${spring.datasource.url}");
        assertThat(prod.getProperty("spring.flyway.user")).isEqualTo("${spring.datasource.username}");
        assertThat(prod.getProperty("spring.flyway.password")).isEqualTo("${spring.datasource.password}");
    }

    @Test
    void theDefaultProfileKeepsTheH2PoolFreeOfIt() throws IOException {
        Properties base = PropertiesLoaderUtils.loadProperties(new ClassPathResource("application.properties"));
        assertThat(base.getProperty("spring.datasource.hikari.connection-init-sql")).isNull();
    }
}
