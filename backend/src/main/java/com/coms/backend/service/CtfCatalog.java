package com.coms.backend.service;

import com.coms.backend.dto.CtfDto.CtfArtifact;
import com.coms.backend.dto.CtfDto.CtfAttachment;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.core.io.ClassPathResource;
import org.springframework.core.io.support.PathMatchingResourcePatternResolver;
import org.springframework.stereotype.Component;

import java.io.IOException;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HexFormat;
import java.util.Collections;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.HashSet;
import java.util.Set;
import java.util.regex.Pattern;

@Component
public class CtfCatalog {
    private static final Set<String> CATEGORIES = Set.of("WEB", "APP", "REVERSING", "CRYPTO", "FORENSICS", "NETWORK", "LOGS", "STEGO", "MISC");
    private static final Set<String> DIFFICULTIES = Set.of("BEGINNER", "INTERMEDIATE", "ADVANCED");
    /** Platinum I: the catalog's filters list Bronze through Platinum, so a higher tier would fall out of every filter. */
    static final int MAX_TIER = 20;
    public static final String DEFAULT_AUTHOR = "COM's 운영진";
    private static final Pattern ID = Pattern.compile("[a-z][a-z0-9-]{2,79}");
    /** Attachments live in ctf/files/{id}/{name}; the name pattern keeps a listed name from ever being a path. */
    static final Pattern ATTACHMENT_NAME = Pattern.compile("[A-Za-z0-9][A-Za-z0-9._-]{0,79}");
    static final long MAX_ATTACHMENT_BYTES = 5L * 1024 * 1024;
    private static final Pattern DIGEST = Pattern.compile("[0-9a-f]{64}");

    private final Map<String, Source> entries;

    public CtfCatalog() throws IOException {
        ObjectMapper json = new ObjectMapper();
        Map<String, Source> loaded = new LinkedHashMap<>();
        Set<Integer> numbers = new HashSet<>();
        var resources = new PathMatchingResourcePatternResolver().getResources("classpath*:ctf/*.json");
        Arrays.sort(resources, (left, right) -> left.getFilename().compareTo(right.getFilename()));
        for (var resource : resources) {
            try (var stream = resource.getInputStream()) {
                Source[] contents = json.readValue(stream, Source[].class);
                if (contents == null) throw new IllegalStateException("CTF catalog is empty: " + resource.getFilename());
                for (Source entry : contents) {
                    validate(entry);
                    verifyAttachments(entry);
                    if (loaded.putIfAbsent(entry.id(), entry) != null)
                        throw new IllegalStateException("Duplicate CTF challenge: " + entry.id());
                    if (!numbers.add(entry.number()))
                        throw new IllegalStateException("Duplicate CTF challenge number: " + entry.number());
                }
            }
        }
        if (loaded.isEmpty()) throw new IllegalStateException("No CTF challenges were packaged");
        entries = Collections.unmodifiableMap(loaded);
    }

    public List<Source> all() { return List.copyOf(entries.values()); }

    public Source get(String id) { return entries.get(id); }

    /** {@code number} is the stable, unique public number; {@code tier} uses the algorithm judge's scale (1 = Bronze V), capped at {@link #MAX_TIER}. */
    public record Source(String id, Integer number, String title, String category, String difficulty, Integer tier, String summary,
                         String briefing, String hint, String flagFormat, List<CtfArtifact> artifacts, String answerDigest,
                         List<CtfAttachment> attachments, String author, String source, String sourceUrl, String publishedAt, String explanation) {
        public Source {
            attachments = attachments == null ? List.of() : attachments;
            author = blank(author) ? DEFAULT_AUTHOR : author;
        }

        /** A challenge without credits or a write-up. */
        public Source(String id, Integer number, String title, String category, String difficulty, Integer tier, String summary,
                      String briefing, String hint, String flagFormat, List<CtfArtifact> artifacts, String answerDigest,
                      List<CtfAttachment> attachments) {
            this(id, number, title, category, difficulty, tier, summary, briefing, hint, flagFormat, artifacts, answerDigest, attachments, null, null, null, null, null);
        }

        /** A challenge without downloadable files. */
        public Source(String id, Integer number, String title, String category, String difficulty, Integer tier, String summary,
                      String briefing, String hint, String flagFormat, List<CtfArtifact> artifacts, String answerDigest) {
            this(id, number, title, category, difficulty, tier, summary, briefing, hint, flagFormat, artifacts, answerDigest, List.of());
        }
    }

    private static void validate(Source item) {
        if (item == null || item.id() == null || !ID.matcher(item.id()).matches()
                || item.number() == null || item.number() < 1
                || !CATEGORIES.contains(item.category()) || !DIFFICULTIES.contains(item.difficulty())
                || item.tier() == null || item.tier() < 1 || item.tier() > MAX_TIER
                || blank(item.title()) || blank(item.summary()) || blank(item.briefing()) || blank(item.hint())
                || blank(item.flagFormat()) || item.artifacts() == null || (item.artifacts().isEmpty() && item.attachments().isEmpty())
                || item.artifacts().stream().anyMatch(artifact -> artifact == null || blank(artifact.name()) || blank(artifact.content()))
                || item.answerDigest() == null || !DIGEST.matcher(item.answerDigest()).matches()
                || item.attachments().stream().anyMatch(file -> file == null || file.name() == null || !ATTACHMENT_NAME.matcher(file.name()).matches()
                        || file.size() < 1 || file.size() > MAX_ATTACHMENT_BYTES || file.sha256() == null || !DIGEST.matcher(file.sha256()).matches())
                || item.attachments().stream().map(CtfAttachment::name).distinct().count() != item.attachments().size()
                || (item.sourceUrl() != null && !item.sourceUrl().matches("https://[^\\s\"<>]{1,500}"))
                || !validDate(item.publishedAt()))
            throw new IllegalStateException("Invalid CTF challenge content");
    }

    /** A listed file that is missing, or whose size or SHA-256 differs from the listing, stops the catalog from loading. */
    private static void verifyAttachments(Source item) throws IOException {
        for (CtfAttachment file : item.attachments()) {
            var resource = new ClassPathResource("ctf/files/" + item.id() + "/" + file.name());
            if (!resource.exists()) throw new IllegalStateException("CTF attachment is missing: " + item.id() + "/" + file.name());
            byte[] bytes;
            try (var stream = resource.getInputStream()) { bytes = stream.readNBytes((int) MAX_ATTACHMENT_BYTES + 1); }
            if (bytes.length != file.size() || !HexFormat.of().formatHex(sha256(bytes)).equals(file.sha256()))
                throw new IllegalStateException("CTF attachment does not match its listing: " + item.id() + "/" + file.name());
        }
    }

    private static byte[] sha256(byte[] bytes) {
        try { return MessageDigest.getInstance("SHA-256").digest(bytes); }
        catch (NoSuchAlgorithmException e) { throw new IllegalStateException(e); }
    }

    private static boolean validDate(String value) {
        if (value == null) return true;
        try { java.time.LocalDate.parse(value); return true; } catch (java.time.format.DateTimeParseException invalid) { return false; }
    }

    private static boolean blank(String value) { return value == null || value.isBlank(); }
}
