package com.coms.backend.service;

import com.coms.backend.domain.ExternalContest;
import com.coms.backend.repository.ExternalContestRepository;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;

import java.io.IOException;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.URI;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** 클래스 전체 트랜잭션이 없는 쪽: 스케줄러와 같은 조건(트랜잭션 밖)에서 정리·저장이 실제로 되는지 본다. */
@SpringBootTest(properties = {
        "jwt.secret=test-secret-key-with-at-least-32-chars",
        "spring.datasource.url=jdbc:h2:mem:external-contest-hardening;MODE=PostgreSQL;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1"
})
class ExternalContestHardeningTest {
    private static final ObjectMapper JSON = new ObjectMapper();
    private static final Instant NOW = Instant.parse("2026-12-09T00:00:00Z");
    private static final Clock CLOCK = Clock.fixed(NOW, ZoneOffset.UTC);

    @Autowired ExternalContestRepository repository;

    @AfterEach
    void clean() {
        repository.deleteAll();
    }

    @Test
    void expiredContestsAreReallyDeletedWithoutAnOuterTransaction() {
        ExternalContest old = new ExternalContest("CODEFORCES", "1");
        old.update("old", NOW.minus(Duration.ofDays(20)), NOW.minus(Duration.ofDays(19)), "https://codeforces.com/contest/1", "ALGORITHM", NOW);
        ExternalContest recent = new ExternalContest("CODEFORCES", "2");
        recent.update("recent", NOW.minus(Duration.ofDays(2)), NOW.minus(Duration.ofDays(1)), "https://codeforces.com/contest/2", "ALGORITHM", NOW);
        repository.save(old);
        repository.save(recent);

        var service = new ExternalContestService(repository, CLOCK, true,
                uri -> uri.getHost().contains("codeforces") ? "{\"status\":\"OK\",\"result\":[]}" : "[]");
        service.refreshAll();

        assertThat(repository.findAll()).extracting(ExternalContest::getExternalId).containsExactly("2");
    }

    @Test
    void aBodyThatStallsAfterTheHeadersIsCutOffInsteadOfHangingForever() throws Exception {
        try (ServerSocket server = new ServerSocket(0, 1, InetAddress.getLoopbackAddress())) {
            Thread stall = Thread.startVirtualThread(() -> {
                try (var socket = server.accept()) {
                    socket.getOutputStream().write("HTTP/1.1 200 OK\r\nContent-Length: 100000\r\n\r\nabc".getBytes());
                    socket.getOutputStream().flush();
                    Thread.sleep(10_000);
                } catch (Exception ignored) {
                    // 클라이언트가 끊으면 끝난다.
                }
            });
            var fetcher = ExternalContestService.httpFetcher(1);
            long started = System.nanoTime();
            assertThatThrownBy(() -> fetcher.get(URI.create("http://127.0.0.1:" + server.getLocalPort() + "/x"))).isInstanceOf(IOException.class);
            assertThat(Duration.ofNanos(System.nanoTime() - started)).isLessThan(Duration.ofSeconds(5));
            stall.interrupt();
        }
    }

    @Test
    void oneHangingSourceDoesNotStopTheOtherFromBeingStored() {
        var service = new ExternalContestService(repository, CLOCK, true, uri -> {
            if (uri.getHost().contains("codeforces")) throw new IOException("stalled");
            return "[{\"id\":7,\"title\":\"ok CTF\",\"start\":\"2026-12-11T12:00:00+00:00\",\"finish\":\"2026-12-12T12:00:00+00:00\"}]";
        });
        var counts = service.refreshAll();
        assertThat(counts.get("CODEFORCES")).isEqualTo(-1);
        assertThat(counts.get("CTFTIME")).isEqualTo(1);
        assertThat(repository.findAll()).hasSize(1);
    }

    @Test
    void badItemsAreSkippedTitlesCappedAndWildTimesClamped() throws Exception {
        String ctf = "[" +
                "{\"id\":1,\"title\":\"" + "T".repeat(5000) + "\",\"start\":\"2026-12-11T12:00:00+00:00\",\"finish\":\"2026-12-12T12:00:00+00:00\"}," +
                "{\"id\":2,\"title\":\"bad dates\",\"start\":\"+999999999-12-31T00:00:00Z\",\"finish\":\"nope\"}," +
                "42," +
                "{\"id\":3,\"title\":\"far future\",\"start\":\"2031-01-01T00:00:00+00:00\",\"finish\":\"2031-01-02T00:00:00+00:00\"}," +
                "{\"id\":4,\"title\":\"year long\",\"start\":\"2026-12-11T00:00:00+00:00\",\"finish\":\"2027-12-10T00:00:00+00:00\"}]";
        var parsed = ExternalContestService.parseCtftime(JSON.readTree(ctf), NOW);
        assertThat(parsed).extracting(ExternalContestService.Parsed::externalId).containsExactly("1", "4");
        assertThat(parsed.get(0).title()).hasSize(200);
        // 길이는 최대 30일로 자른다.
        assertThat(Duration.between(parsed.get(1).startAt(), parsed.get(1).endAt())).isEqualTo(Duration.ofDays(30));

        String cf = "{\"status\":\"OK\",\"result\":[" +
                "{\"id\":10,\"name\":\"ok\",\"phase\":\"BEFORE\",\"durationSeconds\":7200,\"startTimeSeconds\":1797345300}," +
                "{\"id\":11,\"name\":\"x\",\"phase\":\"BEFORE\",\"durationSeconds\":7200,\"startTimeSeconds\":9999999999999}," +
                "\"junk\"," +
                "{\"id\":12,\"name\":\"long\",\"phase\":\"BEFORE\",\"durationSeconds\":99999999,\"startTimeSeconds\":1797345300}]}";
        var cfParsed = ExternalContestService.parseCodeforces(JSON.readTree(cf), NOW);
        assertThat(cfParsed).extracting(ExternalContestService.Parsed::externalId).containsExactly("10", "12");
        assertThat(Duration.between(cfParsed.get(1).startAt(), cfParsed.get(1).endAt())).isEqualTo(Duration.ofDays(30));
    }

    @Test
    void aContestThatIsStillListedButFailedValidationKeepsItsCachedRowWhileAVanishedOneIsPruned() {
        Instant start = NOW.plus(Duration.ofDays(10));
        for (String id : new String[] {"1", "2"}) {
            ExternalContest c = new ExternalContest("CTFTIME", id);
            c.update("cached " + id, start, start.plus(Duration.ofDays(1)), "https://ctftime.org/event/" + id + "/", "CTF", NOW);
            repository.save(c);
        }
        // 1 은 응답에 있지만 날짜가 깨졌다. 2 는 응답에서 사라졌다.
        String body = "[{\"id\":1,\"title\":\"still here\",\"start\":\"garbage\",\"finish\":\"garbage\"}]";
        var service = new ExternalContestService(repository, CLOCK, true, uri -> uri.getHost().contains("codeforces") ? "{\"status\":\"OK\",\"result\":[]}" : body);
        service.refreshAll();
        assertThat(repository.findAll()).extracting(ExternalContest::getExternalId).containsExactly("1");
    }
}
