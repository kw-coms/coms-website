package com.coms.backend.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.jdbc.datasource.init.ScriptUtils;
import org.springframework.core.io.ClassPathResource;

import java.io.IOException;
import java.sql.Connection;
import java.time.Instant;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class ExternalAlgorithmCatalogTest {
    private static final ObjectMapper JSON = new ObjectMapper();

    @Test
    void validatesAndBoundsOfficialMetadata() throws Exception {
        String body = """
                {"status":"OK","result":{"problems":[
                  {"contestId":1200,"index":"A","name":"A safe problem","type":"PROGRAMMING","rating":800,"tags":["implementation","two pointers"]},
                  {"contestId":1200,"index":"A","name":"duplicate","type":"PROGRAMMING","rating":800},
                  {"contestId":100,"index":"../wrong","name":"bad link","type":"PROGRAMMING","rating":1400},
                  {"contestId":1300,"index":"C","name":"Hard task","type":"PROGRAMMING","rating":2400,"tags":["dp"]}
                ]}}
                """;
        var parsed = ExternalAlgorithmCatalog.normalize(JSON.readTree(body));
        assertThat(parsed).hasSize(2);
        assertThat(parsed.getFirst().url()).isEqualTo("https://codeforces.com/problemset/problem/1200/A");
        assertThat(parsed.getLast().rating()).isEqualTo(2400);
        assertThatThrownBy(() -> ExternalAlgorithmCatalog.normalize(JSON.readTree("{\"status\":\"FAILED\"}")))
                .isInstanceOf(IOException.class);
    }

    @Test
    void keepsLastGoodSnapshotWhenTheNextPayloadIsInvalid() throws Exception {
        var database = new DriverManagerDataSource("jdbc:h2:mem:external-algorithms;MODE=PostgreSQL;DB_CLOSE_DELAY=-1", "sa", "");
        try (Connection connection = database.getConnection()) {
            ScriptUtils.executeSqlScript(connection, new ClassPathResource("db/migration/V140__external_algorithm_snapshot.sql"));
        }
        var catalog = new ExternalAlgorithmCatalog(JdbcClient.create(database), false, null);
        var fallback = catalog.listing();
        assertThat(fallback.snapshot()).isTrue();
        assertThat(fallback.problems()).hasSizeGreaterThan(12);
        assertThat(fallback.updatedAt()).isNull();

        String official;
        try (var stream = new ClassPathResource("external-algorithm-snapshot.json").getInputStream()) {
            official = new String(stream.readAllBytes());
        }
        Instant update = Instant.parse("2026-12-07T00:00:00Z");
        catalog.persist(JSON.readTree(official), update);
        assertThat(catalog.listing().snapshot()).isFalse();
        assertThat(catalog.listing().updatedAt()).isEqualTo(update.toString());
        assertThatThrownBy(() -> catalog.persist(JSON.readTree("[]"), update.plusSeconds(60)))
                .isInstanceOf(IOException.class);
        assertThat(catalog.listing().updatedAt()).isEqualTo(update.toString());
    }
}
