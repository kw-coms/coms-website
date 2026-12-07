package com.coms.backend.service;

import com.coms.backend.dto.CtfDto.CtfArtifact;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.core.io.support.PathMatchingResourcePatternResolver;
import org.springframework.stereotype.Component;

import java.io.IOException;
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
    private static final Pattern ID = Pattern.compile("[a-z][a-z0-9-]{2,79}");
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
                         String briefing, String hint, String flagFormat, List<CtfArtifact> artifacts, String answerDigest) {}

    private static void validate(Source item) {
        if (item == null || item.id() == null || !ID.matcher(item.id()).matches()
                || item.number() == null || item.number() < 1
                || !CATEGORIES.contains(item.category()) || !DIFFICULTIES.contains(item.difficulty())
                || item.tier() == null || item.tier() < 1 || item.tier() > MAX_TIER
                || blank(item.title()) || blank(item.summary()) || blank(item.briefing()) || blank(item.hint())
                || blank(item.flagFormat()) || item.artifacts() == null || item.artifacts().isEmpty()
                || item.artifacts().stream().anyMatch(artifact -> artifact == null || blank(artifact.name()) || blank(artifact.content()))
                || item.answerDigest() == null || !DIGEST.matcher(item.answerDigest()).matches())
            throw new IllegalStateException("Invalid CTF challenge content");
    }

    private static boolean blank(String value) { return value == null || value.isBlank(); }
}
