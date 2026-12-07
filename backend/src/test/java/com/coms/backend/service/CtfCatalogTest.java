package com.coms.backend.service;

import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

class CtfCatalogTest {
    @Test void loadsEveryAuthoredChallengeWithUniqueIdsAndDigests() throws Exception {
        var catalog = new CtfCatalog();
        assertThat(catalog.all()).hasSize(240);
        assertThat(catalog.all().stream().map(CtfCatalog.Source::id)).doesNotHaveDuplicates();
        assertThat(catalog.all().stream().map(CtfCatalog.Source::answerDigest)).doesNotHaveDuplicates();
        assertThat(catalog.all().stream().map(CtfCatalog.Source::category).distinct())
                .containsExactlyInAnyOrder("WEB", "APP", "LOGS", "NETWORK", "FORENSICS", "CRYPTO", "MISC", "REVERSING", "STEGO");
    }
}
