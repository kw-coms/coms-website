package com.coms.backend.security;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.time.Clock;
import java.time.Duration;
import java.util.Arrays;
import java.util.Base64;

/**
 * Device cookies for the login lockout (the OWASP "device cookie" pattern). A successful login
 * hands the browser a signed token naming the member; while the account-wide failure lock is on, a
 * login from a browser holding a valid one for that account is not refused by that lock. Someone
 * typing wrong passwords from elsewhere therefore cannot keep the owner out of a browser they have
 * signed in from before. The per-address limits still apply to that browser.
 *
 * <p>The token carries the member's token version, so a password change, a password reset or
 * "log out everywhere" revokes every device cookie together with the sessions. The member is named
 * by the internal {@code Member.id}, so a token cannot reach a new account made later with the same
 * 학번. Like {@link EmailUnsubscribeTokens}, the key is derived from the JWT secret under its own
 * label: no new secret to configure, and a device token can never stand in for a session token.
 */
@Component
public class LoginDeviceTokens {

    public static final Duration TTL = Duration.ofDays(30);
    private static final String ALGORITHM = "HmacSHA256";
    private static final String KEY_LABEL = "coms-login-device-v1";
    private static final int SIGNATURE_BYTES = 16;

    private static final SecureRandom NONCE_RANDOM = new SecureRandom();

    /**
     * A verified, unexpired token. {@code id} is its signature: unique per browser (each token
     * carries a random nonce), so failures sent with one cookie can be counted against that cookie.
     */
    public record Claims(long memberId, int tokenVersion, String id) {}

    private final SecretKeySpec key;
    private final Clock clock;

    public LoginDeviceTokens(@Value("${jwt.secret}") String jwtSecret, Clock clock) {
        if (jwtSecret == null || jwtSecret.isBlank()) {
            throw new IllegalStateException("jwt.secret must be configured");
        }
        byte[] derived = hmac(new SecretKeySpec(jwtSecret.getBytes(StandardCharsets.UTF_8), ALGORITHM), KEY_LABEL);
        this.key = new SecretKeySpec(derived, ALGORITHM);
        this.clock = clock;
    }

    public String issue(long memberId, int tokenVersion) {
        long issuedAt = clock.instant().getEpochSecond();
        byte[] nonce = new byte[8];
        NONCE_RANDOM.nextBytes(nonce);
        String payload = encode((memberId + "|" + tokenVersion + "|" + issuedAt + "|" + encode(nonce))
                .getBytes(StandardCharsets.UTF_8));
        return payload + "." + signature(payload);
    }

    /** Returns null for anything malformed, not signed by this server, or older than {@link #TTL}. */
    public Claims verify(String token) {
        if (token == null || token.length() > 256) {
            return null;
        }
        int dot = token.indexOf('.');
        if (dot <= 0 || !MessageDigest.isEqual(
                signature(token.substring(0, dot)).getBytes(StandardCharsets.US_ASCII),
                token.substring(dot + 1).getBytes(StandardCharsets.US_ASCII))) {
            return null;
        }
        try {
            String[] parts = new String(Base64.getUrlDecoder().decode(token.substring(0, dot)), StandardCharsets.UTF_8)
                    .split("\\|", -1);
            if (parts.length != 4) {
                return null;
            }
            long issuedAt = Long.parseLong(parts[2]);
            long now = clock.instant().getEpochSecond();
            // 0 <= issuedAt <= now keeps the subtraction from overflowing.
            if (issuedAt < 0 || issuedAt > now || now - issuedAt >= TTL.getSeconds()) {
                return null;
            }
            return new Claims(Long.parseLong(parts[0]), Integer.parseInt(parts[1]), token.substring(dot + 1));
        } catch (IllegalArgumentException e) {
            return null;
        }
    }

    private String signature(String payload) {
        return encode(Arrays.copyOf(hmac(key, payload), SIGNATURE_BYTES));
    }

    private static String encode(byte[] bytes) {
        return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
    }

    private static byte[] hmac(SecretKeySpec key, String message) {
        try {
            Mac mac = Mac.getInstance(ALGORITHM);
            mac.init(key);
            return mac.doFinal(message.getBytes(StandardCharsets.UTF_8));
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException("HmacSHA256 is unavailable", e);
        }
    }
}
