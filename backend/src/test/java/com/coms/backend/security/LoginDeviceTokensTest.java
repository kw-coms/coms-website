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
    void tokenExpiresAfterThirtyDays() {
        String token = tokens.issue(42L, 3);
        Clock almost = Clock.fixed(NOW.plus(LoginDeviceTokens.TTL).minusSeconds(1), ZoneOffset.UTC);
        Clock expired = Clock.fixed(NOW.plus(LoginDeviceTokens.TTL), ZoneOffset.UTC);

        assertThat(new LoginDeviceTokens(SECRET, almost).verify(token)).isNotNull();
        assertThat(new LoginDeviceTokens(SECRET, expired).verify(token)).isNull();
    }
}
