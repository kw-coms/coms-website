package com.coms.backend.service;

import com.coms.backend.repository.ExternalContestRepository;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.transaction.annotation.Transactional;

import java.io.IOException;
import java.net.URI;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

@SpringBootTest(properties = {
        "jwt.secret=test-secret-key-with-at-least-32-chars",
        "spring.datasource.url=jdbc:h2:mem:external-contest-test;MODE=PostgreSQL;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1"
})
@Transactional
class ExternalContestServiceTest {
    private static final ObjectMapper JSON = new ObjectMapper();
    private static final Instant NOW = Instant.parse("2026-12-09T00:00:00Z");
    private static final Clock CLOCK = Clock.fixed(NOW, ZoneOffset.UTC);

    // 실제 응답에서 필요한 필드만 남긴 모양 그대로다(2026-12-09 에 받아 확인함).
    private static final String CODEFORCES = """
            {"status":"OK","result":[
              {"id":2297,"name":"Codeforces Round (Div. 2)","type":"CF","phase":"BEFORE","durationSeconds":7200,"startTimeSeconds":1797345300},
              {"id":2290,"name":"Already finished","type":"CF","phase":"FINISHED","durationSeconds":7200,"startTimeSeconds":1790000000},
              {"id":2298,"name":"","type":"CF","phase":"BEFORE","durationSeconds":7200,"startTimeSeconds":1797345300}
            ]}""";
    private static final String CTFTIME = """
            [{"id":3367,"title":"niteCTF 2026","start":"2026-12-11T12:00:00+00:00","finish":"2026-12-13T12:00:00+00:00",
              "url":"https://evil.example/","ctftime_url":"https://ctftime.org/event/3367/"},
             {"id":3368,"title":"Bad dates","start":"soon","finish":"later"}]""";

    @Autowired ExternalContestRepository repository;

    @BeforeEach
    void clean() {
        repository.deleteAll();
    }

    @Test
    void parsesOnlyUpcomingCodeforcesContestsAndUsesTheCtftimeEventPage() throws Exception {
        var cf = ExternalContestService.parseCodeforces(JSON.readTree(CODEFORCES), NOW);
        assertThat(cf).hasSize(1);
        assertThat(cf.getFirst().url()).isEqualTo("https://codeforces.com/contest/2297");
        assertThat(cf.getFirst().endAt().getEpochSecond() - cf.getFirst().startAt().getEpochSecond()).isEqualTo(7200);

        var ctf = ExternalContestService.parseCtftime(JSON.readTree(CTFTIME), NOW);
        assertThat(ctf).hasSize(1);
        assertThat(ctf.getFirst().url()).isEqualTo("https://ctftime.org/event/3367/");

        assertThatThrownBy(() -> ExternalContestService.parseCodeforces(JSON.readTree("{\"status\":\"FAILED\"}"), NOW))
                .isInstanceOf(IOException.class);
        assertThatThrownBy(() -> ExternalContestService.parseCtftime(JSON.readTree("{}"), NOW)).isInstanceOf(IOException.class);
    }

    @Test
    void oneSourceDownKeepsTheOtherAndThePreviouslyStoredRows() {
        var healthy = new ExternalContestService(repository, CLOCK, true, uri -> uri.getHost().contains("codeforces") ? CODEFORCES : CTFTIME);
        var counts = healthy.refreshAll();
        assertThat(counts).containsEntry("CODEFORCES", 1).containsEntry("CTFTIME", 1);
        assertThat(repository.count()).isEqualTo(2);

        var codeforcesDown = new ExternalContestService(repository, CLOCK, true, uri -> {
            if (uri.getHost().contains("codeforces")) throw new IOException("boom");
            return "[]";
        });
        var after = codeforcesDown.refreshAll();
        assertThat(after).containsEntry("CODEFORCES", -1).containsEntry("CTFTIME", 0);
        // CF 행은 그대로, CTFtime 은 성공 응답(빈 목록)대로 비워진다.
        assertThat(repository.findBySource("CODEFORCES")).hasSize(1);
        assertThat(repository.findBySource("CTFTIME")).isEmpty();
    }

    @Test
    void garbageResponseNeverReplacesGoodData() {
        new ExternalContestService(repository, CLOCK, true, uri -> uri.getHost().contains("codeforces") ? CODEFORCES : CTFTIME).refreshAll();
        var garbage = new ExternalContestService(repository, CLOCK, true, (URI uri) -> "<html>blocked</html>");
        assertThat(garbage.refreshAll()).containsEntry("CODEFORCES", -1).containsEntry("CTFTIME", -1);
        assertThat(repository.count()).isEqualTo(2);
    }

    @Test
    void upcomingListsWithinTheRangeInStartOrder() {
        new ExternalContestService(repository, CLOCK, true, uri -> uri.getHost().contains("codeforces") ? CODEFORCES : CTFTIME).refreshAll();
        var service = new ExternalContestService(repository, CLOCK, true, uri -> "[]");
        assertThat(service.upcoming(NOW, NOW.plusSeconds(30L * 86400))).extracting("source").containsExactly("CTFTIME", "CODEFORCES");
        assertThat(service.upcoming(NOW, NOW.plusSeconds(86400))).isEmpty();
        assertThat(service.next(1, null)).hasSize(1);
        assertThat(service.next(5, "ALGORITHM")).extracting("source").containsExactly("CODEFORCES");
    }
}
