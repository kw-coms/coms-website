package com.coms.backend.service;

import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.web.server.ResponseStatusException;

import java.nio.file.Path;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verifyNoInteractions;

class CtfLabServiceTest {
    private static final Instant START = Instant.parse("2026-12-16T01:00:00Z");

    @Test void anInstanceEndsAtItsLifetimeOrFifteenMinutesAfterItsLastRequest() {
        var busy = instance("running", START.plus(CtfLabService.LIFETIME), START.plus(Duration.ofMinutes(50)));
        assertThat(busy.endsAt()).isEqualTo(START.plus(Duration.ofMinutes(60)));
        var idle = instance("running", START.plus(CtfLabService.LIFETIME), START.plus(Duration.ofMinutes(10)));
        assertThat(idle.endsAt()).isEqualTo(START.plus(Duration.ofMinutes(25)));
        assertThat(idle.usableAt(START.plus(Duration.ofMinutes(25)).minusNanos(1))).isTrue();
        assertThat(idle.usableAt(START.plus(Duration.ofMinutes(25)))).isFalse();
        assertThat(busy.usableAt(START.plus(Duration.ofMinutes(60)))).isFalse();
        // A stop moves expiresAt up to the stop; a stopped instance is never usable.
        var stopped = instance("stopped", START.plus(Duration.ofMinutes(5)), START);
        assertThat(stopped.endsAt()).isEqualTo(START.plus(Duration.ofMinutes(5)));
        assertThat(stopped.usableAt(START)).isFalse();
    }

    @Test void offUnknownLabsAndMalformedOrOverlongIdsAreNotFoundBeforeAnyQuery() {
        JdbcClient jdbc = mock(JdbcClient.class);
        LabdClient labd = mock(LabdClient.class);
        var transactions = mock(org.springframework.transaction.PlatformTransactionManager.class);
        var off = new CtfLabService(false, 8, new CtfLabCatalog(), new CtfLabFlags(Path.of("missing-ctf-lab-key")), labd, jdbc, transactions, Clock.systemUTC());
        var on = new CtfLabService(true, 8, new CtfLabCatalog(), new CtfLabFlags(Path.of("missing-ctf-lab-key")), labd, jdbc, transactions, Clock.systemUTC());
        String tooLong = "0123456789abcdef".repeat(1000);
        for (Runnable start : new Runnable[]{() -> off.start("2099000001", "sample"), () -> on.start("2099000001", "missing"),
                () -> on.start("2099000001", null),
                () -> off.authorize("2099000001", "0123456789abcdef"), () -> off.stop("2099000001", "sample", "0123456789abcdef"),
                () -> on.authorize("2099000001", null), () -> on.authorize("2099000001", "0123456789ABCDEF"),
                () -> on.authorize("2099000001", "../0123456789abc"), () -> on.authorize("2099000001", tooLong),
                () -> on.stop("2099000001", "sample", "0123456789abcde"), () -> on.stop("2099000001", "sample", tooLong),
                () -> on.stop("2099000001", "missing", "0123456789abcdef")})
            assertThatThrownBy(start::run).isInstanceOfSatisfying(ResponseStatusException.class,
                    refused -> assertThat(refused.getStatusCode().value()).isEqualTo(404));
        verifyNoInteractions(jdbc, labd, transactions);
    }

    @Test void theCatalogueRefusesBadAndDuplicateIds() {
        assertThat(new CtfLabCatalog().get("sample")).isNotNull();
        assertThat(new CtfLabCatalog().get("missing")).isNull();
        for (String bad : new String[]{"Sample", "../x", "a", "x".repeat(33), "1lab"})
            assertThatThrownBy(() -> new CtfLabCatalog(java.util.List.of(new CtfLabCatalog.Lab(bad, null)))).isInstanceOf(IllegalStateException.class);
        assertThatThrownBy(() -> new CtfLabCatalog(java.util.List.of(new CtfLabCatalog.Lab("web-one", null), new CtfLabCatalog.Lab("web-one", null))))
                .isInstanceOf(IllegalStateException.class);
    }

    private static CtfLabService.Instance instance(String state, Instant expiresAt, Instant lastSeenAt) {
        return new CtfLabService.Instance("0123456789abcdef", 1, "sample", state, START, expiresAt, lastSeenAt);
    }
}
