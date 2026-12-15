package com.coms.backend.service;

import org.springframework.stereotype.Component;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Pattern;

/**
 * The live labs (docs/ctf-live-labs.md), keyed by {@code labId}. A lab's id also names its files under {@code ctf-labs/}
 * and its image, so the pattern keeps it to a short lowercase name. The repository holds no flag or key for a lab.
 */
@Component
public class CtfLabCatalog {
    static final Pattern ID = Pattern.compile("[a-z][a-z0-9-]{1,31}");
    /** {@code sample} is the isolation probe page (ctf-labs/sample): it holds no flag. */
    private static final List<Lab> LABS = List.of(new Lab("sample"));

    public record Lab(String id) {}

    private final Map<String, Lab> labs = new LinkedHashMap<>();

    public CtfLabCatalog() { this(LABS); }

    CtfLabCatalog(List<Lab> entries) {
        for (Lab lab : entries) {
            if (lab == null || lab.id() == null || !ID.matcher(lab.id()).matches())
                throw new IllegalStateException("Invalid CTF lab id");
            if (labs.putIfAbsent(lab.id(), lab) != null) throw new IllegalStateException("Duplicate CTF lab: " + lab.id());
        }
    }

    /** Null for an unknown id. */
    public Lab get(String id) { return id == null ? null : labs.get(id); }
}
