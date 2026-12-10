package com.coms.backend.service;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.util.HexFormat;

import static org.assertj.core.api.Assertions.assertThat;

class CtfCatalogTest {
    @TempDir Path dir;

    /** Digest of a flag invented here; the real digests live only on the server. */
    private static String digestOf(String id, String flag) throws Exception {
        return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest((id + "\n" + flag).getBytes(StandardCharsets.UTF_8)));
    }

    private CtfCatalog withFile(String content) throws Exception {
        Path file = dir.resolve("ctf-digests.json");
        Files.writeString(file, content);
        return new CtfCatalog(file);
    }

    @Test void digestsComeFromTheServerFileAndUnknownIdsAreIgnored() throws Exception {
        String id = new CtfCatalog(dir.resolve("absent.json")).all().get(0).id();
        var catalog = withFile("{\"" + id + "\":\"" + digestOf(id, "COMS{invented_for_this_test}") + "\",\"no-such-challenge\":\"" + "a".repeat(64) + "\"}");
        assertThat(catalog.get(id).answerDigest()).isEqualTo(digestOf(id, "COMS{invented_for_this_test}"));
        assertThat(catalog.get("no-such-challenge")).isNull();
        assertThat(catalog.all()).hasSize(244);
        assertThat(catalog.all().stream().filter(item -> item.answerDigest() == null)).hasSize(243);
    }

    @Test void missingOrMalformedDigestFileStillStartsWithEveryChallengeListedUngradable() throws Exception {
        var absent = new CtfCatalog(dir.resolve("absent.json"));
        assertThat(absent.all()).hasSize(244).allSatisfy(item -> assertThat(item.answerDigest()).isNull());
        String first = absent.all().get(0).id(), good = "\"" + first + "\":\"" + "a".repeat(64) + "\"";
        for (String broken : new String[]{"", "not json", "[1,2]", "{\"a\":", "null",
                "{" + good + "," + good + "}",                           // duplicate key
                "{" + good + "} {\"x\":\"" + "b".repeat(64) + "\"}",   // a second value after the object
                "{" + good + "} garbage"})
            assertThat(withFile(broken).all()).as(broken).hasSize(244).allSatisfy(item -> assertThat(item.answerDigest()).isNull());
        String id = absent.all().get(0).id();
        // A bad value costs only its own entry; a directory in place of the file is simply unreadable.
        var partial = withFile("{\"" + id + "\":\"not-a-digest\"}");
        assertThat(partial.get(id).answerDigest()).isNull();
        assertThat(new CtfCatalog(dir)).extracting(c -> c.all().size()).isEqualTo(244);
    }

    @Test void loadsEveryAuthoredChallengeWithUniqueIds() throws Exception {
        var catalog = new CtfCatalog(dir.resolve("absent.json"));
        assertThat(catalog.all()).hasSize(244);
        assertThat(catalog.all().stream().map(CtfCatalog.Source::id)).doesNotHaveDuplicates();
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
        var catalog = new CtfCatalog(dir.resolve("absent.json"));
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
