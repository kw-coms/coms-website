package com.coms.backend.service;

import com.coms.backend.domain.ExternalContest;
import com.coms.backend.repository.ExternalContestRepository;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * 외부 대회 일정. 6시간마다 Codeforces(알고리즘)와 CTFtime(CTF)에서 예정 대회를 받아 DB에 둔다.
 * 출처마다 따로 받고 따로 저장해서, 한 곳이 죽어도 다른 곳과 화면은 마지막으로 받은 내용 그대로 나온다.
 * AtCoder 는 공식 API 가 없고 kenkoooo 목록에는 예정 대회가 없어(전부 지난 대회) 넣지 않았다.
 */
@Service
public class ExternalContestService {
    private static final Logger LOG = LoggerFactory.getLogger(ExternalContestService.class);
    private static final ObjectMapper JSON = new ObjectMapper();
    static final URI CODEFORCES = URI.create("https://codeforces.com/api/contest.list");
    static final int MAX_BYTES = 4 * 1024 * 1024;
    static final int CTF_WINDOW_DAYS = 60;

    /** 한 번 받아오는 일. 테스트에서는 네트워크 없이 바꿔 끼운다. */
    @FunctionalInterface
    interface Fetcher {
        String get(URI uri) throws IOException, InterruptedException;
    }

    public record Parsed(String externalId, String title, Instant startAt, Instant endAt, String url) {}

    public record ContestView(String source, String title, Instant startAt, Instant endAt, String url, String category) {}

    private final ExternalContestRepository repository;
    private final Clock clock;
    private final boolean enabled;
    private final Fetcher fetcher;

    @Autowired
    public ExternalContestService(ExternalContestRepository repository, Clock clock,
                                  @Value("${coms.contests.enabled:false}") boolean enabled) {
        this(repository, clock, enabled, httpFetcher());
    }

    ExternalContestService(ExternalContestRepository repository, Clock clock, boolean enabled, Fetcher fetcher) {
        this.repository = repository;
        this.clock = clock;
        this.enabled = enabled;
        this.fetcher = fetcher;
    }

    @Transactional(readOnly = true)
    public List<ContestView> upcoming(Instant from, Instant to) {
        return repository.findByEndAtAfterAndStartAtBeforeOrderByStartAtAsc(from, to).stream().map(ExternalContestService::view).toList();
    }

    @Transactional(readOnly = true)
    public List<ContestView> next(int limit, String category) {
        return repository.findByEndAtAfterOrderByStartAtAsc(Instant.now(clock)).stream()
                .filter(c -> category == null || category.equals(c.getCategory()))
                .limit(limit).map(ExternalContestService::view).toList();
    }

    private static ContestView view(ExternalContest c) {
        return new ContestView(c.getSource(), c.getTitle(), c.getStartAt(), c.getEndAt(), c.getUrl(), c.getCategory());
    }

    @Scheduled(initialDelayString = "${coms.contests.initial-delay:PT1M}", fixedDelayString = "${coms.contests.interval:PT6H}")
    public void refreshScheduled() {
        if (!enabled) return;
        refreshAll();
    }

    /** 출처별로 격리한다: 한 출처의 실패는 로그만 남기고 다른 출처와 저장된 내용에 영향을 주지 않는다. */
    public Map<String, Integer> refreshAll() {
        Instant now = Instant.now(clock);
        Map<String, Integer> counts = new HashMap<>();
        counts.put("CODEFORCES", refreshSource("CODEFORCES", "ALGORITHM", () -> parseCodeforces(JSON.readTree(fetcher.get(CODEFORCES)), now), now));
        counts.put("CTFTIME", refreshSource("CTFTIME", "CTF", () -> {
            long start = now.getEpochSecond();
            URI uri = URI.create("https://ctftime.org/api/v1/events/?limit=50&start=" + start + "&finish=" + (start + CTF_WINDOW_DAYS * 86400L));
            return parseCtftime(JSON.readTree(fetcher.get(uri)), now);
        }, now));
        try {
            repository.deleteByEndAtBefore(now.minus(Duration.ofDays(7)));
        } catch (RuntimeException failed) {
            LOG.warn("External contest cleanup failed ({})", failed.getClass().getSimpleName());
        }
        return counts;
    }

    @FunctionalInterface
    private interface Parse {
        List<Parsed> run() throws IOException, InterruptedException;
    }

    private int refreshSource(String source, String category, Parse parse, Instant now) {
        try {
            List<Parsed> parsed = parse.run();
            store(source, category, parsed, now);
            return parsed.size();
        } catch (InterruptedException interrupted) {
            Thread.currentThread().interrupt();
            return -1;
        } catch (IOException | RuntimeException failed) {
            // 마지막으로 받은 내용은 그대로 둔다. 응답 본문은 로그에 남기지 않는다.
            LOG.warn("External contest refresh failed for {} ({})", source, failed.getClass().getSimpleName());
            return -1;
        }
    }

    // 행마다 저장한다(한 번에 묶지 않는다): 중간에 실패해도 이미 저장된 행은 쓸 수 있는 데이터다.
    void store(String source, String category, List<Parsed> parsed, Instant now) {
        Map<String, ExternalContest> existing = new HashMap<>();
        for (ExternalContest c : repository.findBySource(source)) existing.put(c.getExternalId(), c);
        Set<String> seen = new HashSet<>();
        for (Parsed p : parsed) {
            seen.add(p.externalId());
            ExternalContest row = existing.getOrDefault(p.externalId(), new ExternalContest(source, p.externalId()));
            row.update(p.title(), p.startAt(), p.endAt(), p.url(), category, now);
            repository.save(row);
        }
        // 출처에서 사라진(취소된) 예정 대회는 지운다. 이미 시작한 대회는 끝날 때까지 둔다.
        for (ExternalContest old : existing.values()) {
            if (!seen.contains(old.getExternalId()) && old.getStartAt().isAfter(now)) repository.delete(old);
        }
    }

    static List<Parsed> parseCodeforces(JsonNode doc, Instant now) throws IOException {
        JsonNode result = doc.path("result");
        if (!"OK".equals(doc.path("status").asText()) || !result.isArray()) throw new IOException("Codeforces response has an invalid shape");
        List<Parsed> out = new ArrayList<>();
        for (JsonNode c : result) {
            if (!"BEFORE".equals(c.path("phase").asText())) continue;
            long id = c.path("id").asLong(-1);
            long start = c.path("startTimeSeconds").asLong(-1);
            long duration = c.path("durationSeconds").asLong(-1);
            String name = clean(c.path("name").asText(""), 200);
            if (id < 1 || start <= 0 || duration <= 0 || name.isEmpty()) continue;
            Instant startAt = Instant.ofEpochSecond(start);
            if (startAt.isBefore(now)) continue;
            out.add(new Parsed(Long.toString(id), name, startAt, startAt.plusSeconds(duration), "https://codeforces.com/contest/" + id));
        }
        return out;
    }

    static List<Parsed> parseCtftime(JsonNode doc, Instant now) throws IOException {
        if (!doc.isArray()) throw new IOException("CTFtime response has an invalid shape");
        List<Parsed> out = new ArrayList<>();
        for (JsonNode e : doc) {
            long id = e.path("id").asLong(-1);
            String title = clean(e.path("title").asText(""), 200);
            if (id < 1 || title.isEmpty()) continue;
            Instant start;
            Instant finish;
            try {
                start = OffsetDateTime.parse(e.path("start").asText()).toInstant();
                finish = OffsetDateTime.parse(e.path("finish").asText()).toInstant();
            } catch (RuntimeException badDate) {
                continue;
            }
            if (!finish.isAfter(start) || finish.isBefore(now)) continue;
            // 외부 응답의 주소는 CTFtime 이벤트 페이지만 쓴다(주최 측 임의 URL 은 쓰지 않는다).
            out.add(new Parsed(Long.toString(id), title, start, finish, "https://ctftime.org/event/" + id + "/"));
        }
        return out;
    }

    private static String clean(String value, int max) {
        String text = value.strip().replaceAll("\\p{Cntrl}", " ");
        return text.length() > max ? text.substring(0, max) : text;
    }

    private static Fetcher httpFetcher() {
        HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5))
                .followRedirects(HttpClient.Redirect.NEVER).build();
        return uri -> {
            HttpRequest request = HttpRequest.newBuilder(uri).timeout(Duration.ofSeconds(15))
                    // CTFtime 은 기본 클라이언트 이름(curl 등)을 막는다.
                    .header("User-Agent", "COMsClubSite/1.0 (+https://coms.kw.ac.kr)")
                    .header("Accept", "application/json").GET().build();
            HttpResponse<java.io.InputStream> response = http.send(request, HttpResponse.BodyHandlers.ofInputStream());
            try (java.io.InputStream body = response.body()) {
                if (response.statusCode() != 200) throw new IOException("HTTP " + response.statusCode());
                byte[] bytes = body.readNBytes(MAX_BYTES + 1);
                if (bytes.length > MAX_BYTES) throw new IOException("response too large");
                return new String(bytes, java.nio.charset.StandardCharsets.UTF_8);
            }
        };
    }
}
