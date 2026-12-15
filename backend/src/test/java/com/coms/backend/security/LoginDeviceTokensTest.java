package com.coms.backend.security;

import org.junit.jupiter.api.Test;

import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.Base64;

import static org.assertj.core.api.Assertions.assertThat;

class LoginDeviceTokensTest {

    private static final String SECRET = "login-device-test-secret-with-32-chars";
    private static final Instant NOW = Instant.parse("2026-12-16T00:00:00Z");
    private final LoginDeviceTokens tokens = new LoginDeviceTokens(SECRET, Clock.fixed(NOW, ZoneOffset.UTC));

    @Test
    void issuedTokenVerifiesToItsMemberAndTokenVersion() {
        String token = tokens.issue(42L, 3);
        LoginDeviceTokens.Claims claims = tokens.verify(token);

        assertThat(claims.memberId()).isEqualTo(42L);
        assertThat(claims.tokenVersion()).isEqualTo(3);
        assertThat(claims.id()).isEqualTo(token.substring(token.indexOf('.') + 1));
        // Each browser's cookie is its own, even when issued in the same second.
        assertThat(tokens.verify(tokens.issue(42L, 3)).id()).isNotEqualTo(claims.id());
    }

    @Test
    void forgedTamperedOrForeignTokensAreRejected() {
        String token = tokens.issue(42L, 3);
        String signature = token.substring(token.indexOf('.') + 1);
        String otherMember = Base64.getUrlEncoder().withoutPadding()
                .encodeToString(("43|3|" + NOW.getEpochSecond()).getBytes(StandardCharsets.UTF_8));

        assertThat(tokens.verify(otherMember + "." + signature)).isNull();
        assertThat(tokens.verify(token.substring(0, token.length() - 1) + (token.endsWith("A") ? "B" : "A"))).isNull();
        assertThat(tokens.verify(new LoginDeviceTokens("another-secret-key-with-at-least-32-chars",
                Clock.fixed(NOW, ZoneOffset.UTC)).issue(42L, 3))).isNull();
        assertThat(tokens.verify(null)).isNull();
        assertThat(tokens.verify("")).isNull();
        assertThat(tokens.verify("no-dot")).isNull();
        assertThat(tokens.verify("." + signature)).isNull();
    }

    @Test
    void wellSignedButMalformedPayloadsAreRejected() {
        long now = NOW.getEpochSecond();
        // The helper signs like the server does: a well-formed payload verifies.
        assertThat(tokens.verify(signed("42|3|" + now + "|bm9uY2U"))).isNotNull();

        assertThat(tokens.verify(signed("42|3|" + now + "|bm9uY2U|"))).isNull();
        assertThat(tokens.verify(signed("42|3|" + now + "|bm9uY2U|extra"))).isNull();
        assertThat(tokens.verify(signed("42|3|" + now))).isNull();
        assertThat(tokens.verify(signed("42|3|" + (now + 60) + "|bm9uY2U"))).isNull();
        assertThat(tokens.verify(signed("42|3|-1|bm9uY2U"))).isNull();
        assertThat(tokens.verify(signed("42|3|" + Long.MIN_VALUE + "|bm9uY2U"))).isNull();
        assertThat(tokens.verify(signed("42|3|" + now + "|" + "n".repeat(300)))).isNull();
    }

    @Test
    void tokenIssuedInTheFutureIsRejected() {
        String ahead = new LoginDeviceTokens(SECRET, Clock.fixed(NOW.plusSeconds(60), ZoneOffset.UTC)).issue(42L, 3);
        assertThat(tokens.verify(ahead)).isNull();
    }

    @Test
    void overlongTokenIsRejected() {
        // A token is its base64url payload, ".", and a 22-character signature. A 256-character one
        // would need a 233-character payload, which no byte string encodes to (233 % 4 == 1), so
        // the longest token that can pass is 255 characters (174 payload bytes) and the next is 257
        // (175 bytes). Both below are signed correctly and carry valid claims: only the cap differs.
        String prefix = "42|3|" + NOW.getEpochSecond() + "|";
        String longest = signed(prefix + "n".repeat(174 - prefix.length()));
        String overlong = signed(prefix + "n".repeat(175 - prefix.length()));

        assertThat(longest).hasSize(255);
        assertThat(tokens.verify(longest)).isNotNull();
        assertThat(overlong).hasSize(257);
        assertThat(tokens.verify(overlong)).isNull();
    }

    private static String signed(String payloadText) {
        try {
            javax.crypto.Mac mac = javax.crypto.Mac.getInstance("HmacSHA256");
            mac.init(new javax.crypto.spec.SecretKeySpec(SECRET.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
            byte[] derived = mac.doFinal("coms-login-device-v1".getBytes(StandardCharsets.UTF_8));
            String payload = Base64.getUrlEncoder().withoutPadding()
                    .encodeToString(payloadText.getBytes(StandardCharsets.UTF_8));
            mac.init(new javax.crypto.spec.SecretKeySpec(derived, "HmacSHA256"));
            byte[] signature = java.util.Arrays.copyOf(mac.doFinal(payload.getBytes(StandardCharsets.UTF_8)), 16);
            return payload + "." + Base64.getUrlEncoder().withoutPadding().encodeToString(signature);
        } catch (java.security.GeneralSecurityException e) {
            throw new IllegalStateException(e);
        }
    }

    @Test
    void tokenExpiresAfterThirtyDays() {
        String token = tokens.issue(42L, 3);
        Clock almost = Clock.fixed(NOW.plus(LoginDeviceTokens.TTL).minusSeconds(1), ZoneOffset.UTC);
        Clock expired = Clock.fixed(NOW.plus(LoginDeviceTokens.TTL), ZoneOffset.UTC);

        assertThat(new LoginDeviceTokens(SECRET, almost).verify(token)).isNotNull();
        assertThat(new LoginDeviceTokens(SECRET, expired).verify(token)).isNull();
    }
}
