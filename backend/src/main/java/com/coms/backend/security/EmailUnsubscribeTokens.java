package com.coms.backend.security;

import com.coms.backend.domain.NotificationEmail;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.time.Clock;
import java.time.Duration;
import java.util.Arrays;
import java.util.Base64;
import java.util.EnumSet;
import java.util.Set;
import java.util.stream.Collectors;

/**
 * Signed, expiring one-click unsubscribe tokens for notification mail. A token names one member
 * and the email categories it turns off (or all of them), so the link in a mail works without a
 * login and cannot be bent to another member or category. The member is named by the internal
 * {@code Member.id}, not the 학번: a link that leaks (forwarded mail, logs) shows no 학번, and an
 * old link cannot reach a new account that signed up again with the same 학번.
 *
 * <p>Like {@link ShareLinkSigner}, the key is derived from the JWT secret under its own label, so
 * no new secret has to be configured and a token here can never stand in for a session token.
 */
@Component
public class EmailUnsubscribeTokens {

    public static final Duration TTL = Duration.ofDays(90);
    private static final String ALGORITHM = "HmacSHA256";
    private static final String KEY_LABEL = "coms-email-unsubscribe-v1";
    private static final String ALL = "ALL";
    private static final int SIGNATURE_BYTES = 16;

    /** A verified token. {@code expired} tokens carry a valid signature but are past their TTL. */
    public record Claims(long memberId, Set<NotificationEmail.Category> categories, boolean all, boolean expired) {}

    private final SecretKeySpec key;
    private final Clock clock;

    public EmailUnsubscribeTokens(@Value("${jwt.secret}") String jwtSecret, Clock clock) {
        if (jwtSecret == null || jwtSecret.isBlank()) {
            throw new IllegalStateException("jwt.secret must be configured");
        }
        byte[] derived = hmac(new SecretKeySpec(jwtSecret.getBytes(StandardCharsets.UTF_8), ALGORITHM), KEY_LABEL);
        this.key = new SecretKeySpec(derived, ALGORITHM);
        this.clock = clock;
    }

    /** Empty {@code categories} means every email category. */
    public String issue(long memberId, Set<NotificationEmail.Category> categories) {
        String scope = categories.isEmpty() ? ALL
                : categories.stream().map(Enum::name).sorted().collect(Collectors.joining(","));
        long expires = clock.instant().plus(TTL).getEpochSecond();
        String payload = encode((memberId + "|" + scope + "|" + expires).getBytes(StandardCharsets.UTF_8));
        return payload + "." + signature(payload);
    }

    /** Returns null for anything malformed or not signed by this server. */
    public Claims verify(String token) {
        if (token == null || token.length() > 512) {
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
                    .split("\\|");
            if (parts.length != 3) {
                return null;
            }
            long memberId = Long.parseLong(parts[0]);
            boolean all = ALL.equals(parts[1]);
            Set<NotificationEmail.Category> categories = all
                    ? EnumSet.allOf(NotificationEmail.Category.class)
                    : Arrays.stream(parts[1].split(",")).map(NotificationEmail.Category::valueOf)
                            .collect(Collectors.toCollection(() -> EnumSet.noneOf(NotificationEmail.Category.class)));
            boolean expired = clock.instant().getEpochSecond() > Long.parseLong(parts[2]);
            return new Claims(memberId, categories, all, expired);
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
