package com.coms.backend.service;

import org.junit.jupiter.api.Assumptions;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.util.HexFormat;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class CtfCatalogTest {
    private static final int CHALLENGE_COUNT = 412;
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

    @Test void everyLabGradesAChallengeThatIsListed() throws Exception {
        var challenges = new CtfCatalog(dir.resolve("absent.json"));
        var labs = new CtfLabCatalog();
        for (String id : java.util.List.of("web-search-output", "web-login-query", "web-object-ref", "web-session", "web-file-download", "web-csrf", "web-ssrf", "web-error-debug",
                "crypto-padding-oracle", "crypto-prefix-hash", "crypto-predictable-token",
                "web-jwt-claim", "web-idor-api", "web-sqli-double-decode", "web-jwt-none", "web-sourcemap", "web-cors", "web-open-redirect")) {
            assertThat(labs.get(id)).as(id).isNotNull();
            assertThat(labs.get(id).challengeId()).isEqualTo(id);
            assertThat(challenges.get(id)).as(id).isNotNull();
            assertThat(challenges.get(id).answerDigest()).as(id).isNull();
        }
    }

    @Test void digestsComeFromTheServerFileAndUnknownIdsAreIgnored() throws Exception {
        String id = new CtfCatalog(dir.resolve("absent.json")).all().get(0).id();
        var catalog = withFile("{\"" + id + "\":\"" + digestOf(id, "COMS{invented_for_this_test}") + "\",\"no-such-challenge\":\"" + "a".repeat(64) + "\"}");
        assertThat(catalog.get(id).answerDigest()).isEqualTo(digestOf(id, "COMS{invented_for_this_test}"));
        assertThat(catalog.get("no-such-challenge")).isNull();
        assertThat(catalog.all().size()).isEqualTo(CHALLENGE_COUNT);
        assertThat(catalog.all().stream().filter(item -> item.answerDigest() == null).count()).isEqualTo(CHALLENGE_COUNT - 1);
    }

    @Test void missingOrMalformedDigestFileStillStartsWithEveryChallengeListedUngradable() throws Exception {
        var absent = new CtfCatalog(dir.resolve("absent.json"));
        assertThat(absent.all().stream().map(CtfCatalog.Source::answerDigest)).hasSize(CHALLENGE_COUNT).containsOnlyNulls();
        String first = absent.all().get(0).id(), good = "\"" + first + "\":\"" + "a".repeat(64) + "\"";
        for (String broken : new String[]{"", "not json", "[1,2]", "{\"a\":", "null",
                "{" + good + "," + good + "}",                           // duplicate key
                "{" + good + "} {\"x\":\"" + "b".repeat(64) + "\"}",   // a second value after the object
                "{" + good + "} garbage"})
            assertThat(withFile(broken).all().stream().map(CtfCatalog.Source::answerDigest)).as(broken).hasSize(CHALLENGE_COUNT).containsOnlyNulls();
        String id = absent.all().get(0).id();
        // A bad value costs only its own entry; a directory in place of the file is simply unreadable.
        var partial = withFile("{\"" + id + "\":\"not-a-digest\"}");
        assertThat(partial.get(id).answerDigest()).isNull();
        assertThat(new CtfCatalog(dir)).extracting(c -> c.all().size()).isEqualTo(CHALLENGE_COUNT);
    }

    /** A live lab's challenge is graded by its instance flag, so it has no digest and the server file holds none for it. */
    private static boolean labBacked(CtfCatalog.Source item) { return new CtfLabCatalog().forChallenge(item.id()) != null; }

    /** Every other challenge is gradable and no two share a digest; a lab-backed one has none. */
    private static void assertEveryChallengeHasAUniqueDigest(CtfCatalog catalog) {
        var digested = catalog.all().stream().filter(item -> !labBacked(item)).toList();
        assertThat(digested).allSatisfy(item -> assertThat(item.answerDigest()).as(item.id()).matches("[0-9a-f]{64}"));
        assertThat(digested.stream().map(CtfCatalog.Source::answerDigest)).doesNotHaveDuplicates();
        assertThat(catalog.all().stream().filter(CtfCatalogTest::labBacked)).isNotEmpty().allSatisfy(item -> assertThat(item.answerDigest()).as(item.id()).isNull());
    }

    /** Runs where the server-only digest file is given (COMS_CTF_DIGESTS_FILE); CI has none, so it is skipped with that reason. */
    @Test void serverDigestFileGradesEveryChallengeWithUniqueDigests() throws Exception {
        String file = System.getenv("COMS_CTF_DIGESTS_FILE");
        Assumptions.assumeTrue(file != null && Files.isRegularFile(Path.of(file)), "COMS_CTF_DIGESTS_FILE is not set; the digests are server-only");
        var catalog = new CtfCatalog(Path.of(file));
        assertThat(catalog.all().size()).isEqualTo(CHALLENGE_COUNT);
        assertEveryChallengeHasAUniqueDigest(catalog);
    }

    /** Always runs: the same uniqueness check on fixture digests built here, and it does catch a repeated digest. */
    @Test void uniquenessCheckOnFixtureDigests() throws Exception {
        var ids = new CtfCatalog(dir.resolve("absent.json")).all().stream().filter(item -> !labBacked(item)).map(CtfCatalog.Source::id).toList();
        var body = new StringBuilder("{");
        for (int i = 0; i < ids.size(); i++) body.append(i == 0 ? "" : ",").append("\"").append(ids.get(i)).append("\":\"").append(digestOf(ids.get(i), "COMS{fixture_" + i + "}")).append("\"");
        assertEveryChallengeHasAUniqueDigest(withFile(body + "}"));
        var repeated = body.toString().replace(digestOf(ids.get(1), "COMS{fixture_1}"), digestOf(ids.get(0), "COMS{fixture_0}")) + "}";
        assertThatThrownBy(() -> assertEveryChallengeHasAUniqueDigest(withFile(repeated))).isInstanceOf(AssertionError.class);
    }

    @Test void loadsEveryAuthoredChallengeWithUniqueIds() throws Exception {
        var catalog = new CtfCatalog(dir.resolve("absent.json"));
        assertThat(catalog.all().size()).isEqualTo(CHALLENGE_COUNT);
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

    @Test void aChallengeWithNeitherTextNorFileIsRejected() throws Exception {
        var validate = CtfCatalog.class.getDeclaredMethod("validate", CtfCatalog.Source.class);
        validate.setAccessible(true);
        var text = java.util.List.of(new com.coms.backend.dto.CtfDto.CtfArtifact("a.txt", "x"));
        validate.invoke(null, new CtfCatalog.Source("web-a", 1, "t", "WEB", "BEGINNER", 1, "s", "b", "h", "f", text, null, java.util.List.of()));
        assertThatThrownBy(() -> validate.invoke(null, new CtfCatalog.Source("web-a", 1, "t", "WEB", "BEGINNER", 1, "s", "b", "h", "f", java.util.List.of(), null, java.util.List.of())))
                .hasCauseInstanceOf(IllegalStateException.class);
    }

    @Test void anAttachmentOnlyChallengeAndARegisteredLabChallengeWithNeitherPass() throws Exception {
        var validate = CtfCatalog.class.getDeclaredMethod("validate", CtfCatalog.Source.class);
        validate.setAccessible(true);
        var file = java.util.List.of(new com.coms.backend.dto.CtfDto.CtfAttachment("a.bin", 5, "0".repeat(64)));
        validate.invoke(null, new CtfCatalog.Source("web-a", 1, "t", "WEB", "BEGINNER", 1, "s", "b", "h", "f", java.util.List.of(), null, file));
        // web-search-output is graded by a live lab (CtfLabCatalog): its material is the running lab.
        validate.invoke(null, new CtfCatalog.Source("web-search-output", 245, "t", "WEB", "BEGINNER", 1, "s", "b", "h", "f", java.util.List.of(), null, java.util.List.of()));
        // The same shape under an id no lab grades is still rejected.
        assertThatThrownBy(() -> validate.invoke(null, new CtfCatalog.Source("web-not-a-lab", 246, "t", "WEB", "BEGINNER", 1, "s", "b", "h", "f", java.util.List.of(), null, java.util.List.of())))
                .hasCauseInstanceOf(IllegalStateException.class);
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
