package com.coms.backend.service;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.GeneralSecurityException;
import java.util.HexFormat;

/**
 * Per-instance lab flags (docs/ctf-live-labs.md section 5):
 * {@code "COMS{" + first 32 hex of HMAC-SHA256(key, labId|memberId|instanceId) + "}"}, which fits the CTF flag pattern.
 * The key is the raw bytes of a server-only file ({@code coms.ctf.lab-key-file}, env {@code COMS_CTF_LAB_KEY_FILE};
 * {@code secrets/answers/ctf-lab-key} on the host), read once at startup. Without it no lab flag exists, and a lab's
 * submission is answered like a challenge without a digest. Neither the key nor a flag is ever logged.
 */
@Component
public class CtfLabFlags {
    static final int MIN_KEY_BYTES = 32;
    private static final long MAX_KEY_BYTES = 4096;
    private static final Logger log = LoggerFactory.getLogger(CtfLabFlags.class);

    private final byte[] key;

    @Autowired
    public CtfLabFlags(@Value("${coms.ctf.lab-key-file:/server-answers/ctf-lab-key}") String keyFile) { this(Path.of(keyFile)); }

    public CtfLabFlags(Path keyFile) { key = read(keyFile); }

    /** Absent, unreadable, a directory, or shorter than {@link #MIN_KEY_BYTES}: no key. */
    private static byte[] read(Path file) {
        try {
            if (Files.isRegularFile(file) && Files.size(file) >= MIN_KEY_BYTES && Files.size(file) <= MAX_KEY_BYTES)
                return Files.readAllBytes(file);
            log.warn("CTF labs: no usable key file ({}); lab flags cannot be graded", file);
        } catch (IOException | RuntimeException unreadable) {
            log.warn("CTF labs: the key file could not be read ({}); lab flags cannot be graded", unreadable.getClass().getSimpleName());
        }
        return null;
    }

    public boolean ready() { return key != null; }

    public String flag(String labId, long memberId, String instanceId) {
        if (key == null) throw new IllegalStateException("No CTF lab key");
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(key, "HmacSHA256"));
            byte[] tag = mac.doFinal((labId + "|" + memberId + "|" + instanceId).getBytes(StandardCharsets.UTF_8));
            return "COMS{" + HexFormat.of().formatHex(tag, 0, 16) + "}";
        } catch (GeneralSecurityException impossible) {
            throw new IllegalStateException("HmacSHA256 is unavailable", impossible);
        }
    }
}
