package com.coms.backend.service;

import org.springframework.stereotype.Component;

import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;

/**
 * The live labs (docs/ctf-live-labs.md), keyed by {@code labId}. A lab's id also names its files under {@code ctf-labs/}
 * and its image, so the pattern keeps it to a short lowercase name. The repository holds no flag or key for a lab:
 * a lab's challenge is graded by the per-instance flag ({@link CtfLabFlags}), not by a digest.
 */
@Component
public class CtfLabCatalog {
    static final Pattern ID = Pattern.compile("[a-z][a-z0-9-]{1,31}");
    /** {@code sample} is the isolation probe page (ctf-labs/sample): it holds no flag, so no challenge. */
    private static final List<Lab> LABS = List.of(new Lab("sample", null),
            new Lab("web-search-output", "web-search-output"), new Lab("web-login-query", "web-login-query"),
            new Lab("web-object-ref", "web-object-ref"), new Lab("web-session", "web-session"),
            new Lab("web-file-download", "web-file-download"), new Lab("web-csrf", "web-csrf"),
            new Lab("web-ssrf", "web-ssrf"), new Lab("web-error-debug", "web-error-debug"),
            new Lab("crypto-padding-oracle", "crypto-padding-oracle"), new Lab("crypto-prefix-hash", "crypto-prefix-hash"),
            new Lab("crypto-predictable-token", "crypto-predictable-token"),
            new Lab("web-jwt-claim", "web-jwt-claim"), new Lab("web-idor-api", "web-idor-api"),
            new Lab("web-sqli-double-decode", "web-sqli-double-decode"), new Lab("web-jwt-none", "web-jwt-none"),
            new Lab("web-sourcemap", "web-sourcemap"), new Lab("web-cors", "web-cors"), new Lab("web-open-redirect", "web-open-redirect"));

    /** {@code challengeId} is the CTF challenge whose flag this lab hands out, or null for a lab without one. */
    public record Lab(String id, String challengeId) {}

    private final Map<String, Lab> labs = new LinkedHashMap<>();

    public CtfLabCatalog() { this(LABS); }

    CtfLabCatalog(List<Lab> entries) {
        Set<String> challenges = new HashSet<>();
        for (Lab lab : entries) {
            if (lab == null || lab.id() == null || !ID.matcher(lab.id()).matches())
                throw new IllegalStateException("Invalid CTF lab id");
            if (labs.putIfAbsent(lab.id(), lab) != null) throw new IllegalStateException("Duplicate CTF lab: " + lab.id());
            if (lab.challengeId() != null && !challenges.add(lab.challengeId()))
                throw new IllegalStateException("Two CTF labs grade one challenge: " + lab.challengeId());
        }
    }

    /** Whether a live lab hands out this challenge's flag; such a challenge needs no files of its own. */
    static boolean isLabChallenge(String challengeId) {
        return LABS.stream().anyMatch(lab -> lab.challengeId() != null && lab.challengeId().equals(challengeId));
    }

    /** Null for an unknown id. */
    public Lab get(String id) { return id == null ? null : labs.get(id); }

    /** The lab that grades this challenge, or null when the challenge is graded by its digest. */
    public Lab forChallenge(String challengeId) {
        if (challengeId == null) return null;
        return labs.values().stream().filter(lab -> challengeId.equals(lab.challengeId())).findFirst().orElse(null);
    }
}
