package com.coms.backend.service;

import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

class CtfCatalogTest {
    @Test void loadsEveryAuthoredChallengeWithUniqueIdsAndDigests() throws Exception {
        var catalog = new CtfCatalog();
        assertThat(catalog.all()).hasSize(244);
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
        // Points follow the difficulty (100/200/300): a higher tier never scores fewer points within a category.
        var rank = java.util.List.of("BEGINNER", "INTERMEDIATE", "ADVANCED");
        catalog.all().stream().collect(java.util.stream.Collectors.groupingBy(CtfCatalog.Source::category)).forEach((category, items) -> {
            var byTier = items.stream().sorted(java.util.Comparator.comparingInt(CtfCatalog.Source::tier)).toList();
            for (int i = 1; i < byTier.size(); i++)
                assertThat(rank.indexOf(byTier.get(i).difficulty())).as(category + " " + byTier.get(i).id())
                        .isGreaterThanOrEqualTo(rank.indexOf(byTier.get(i - 1).difficulty()));
        });
    }

    /** Load itself verifies every listed file (present, size, SHA-256, within 5 MB); this also rejects files nobody lists. */
    @Test void everyPackagedAttachmentIsListedAndWithinTheLimit() throws Exception {
        var catalog = new CtfCatalog();
        var listed = catalog.all().stream().flatMap(item -> item.attachments().stream().map(file -> item.id() + "/" + file.name()))
                .collect(java.util.stream.Collectors.toSet());
        assertThat(listed).hasSizeGreaterThanOrEqualTo(5);
        var root = java.nio.file.Path.of("src/main/resources/ctf/files");
        try (var files = java.nio.file.Files.walk(root)) {
            assertThat(files.filter(java.nio.file.Files::isRegularFile).map(path -> root.relativize(path).toString()))
                    .containsExactlyInAnyOrderElementsOf(listed);
        }
        catalog.all().forEach(item -> item.attachments().forEach(file -> assertThat(file.size()).isLessThanOrEqualTo(5L * 1024 * 1024)));
    }
}
