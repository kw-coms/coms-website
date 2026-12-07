package com.coms.backend.service;

import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

class CtfCatalogTest {
    @Test void loadsEveryAuthoredChallengeWithUniqueIdsAndDigests() throws Exception {
        var catalog = new CtfCatalog();
        assertThat(catalog.all()).hasSize(240);
        assertThat(catalog.all().stream().map(CtfCatalog.Source::id)).doesNotHaveDuplicates();
        assertThat(catalog.all().stream().map(CtfCatalog.Source::answerDigest)).doesNotHaveDuplicates();
        assertThat(catalog.all().stream().map(CtfCatalog.Source::number)).doesNotHaveDuplicates().allSatisfy(number -> assertThat(number).isPositive());
        assertThat(catalog.all().stream().map(CtfCatalog.Source::category).distinct())
                .containsExactlyInAnyOrder("WEB", "APP", "LOGS", "NETWORK", "FORENSICS", "CRYPTO", "MISC", "REVERSING", "STEGO");
        // Tiers stay inside the band of the authored difficulty, so the badge and the points never disagree.
        var bands = java.util.Map.of("BEGINNER", new int[]{1, 7}, "INTERMEDIATE", new int[]{5, 13}, "ADVANCED", new int[]{10, 18});
        for (var item : catalog.all()) {
            int[] band = bands.get(item.difficulty());
            assertThat(item.tier()).as(item.id()).isBetween(band[0], band[1]);
        }
    }
}
