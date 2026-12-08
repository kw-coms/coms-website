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
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.Flow;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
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
    /** 헤더부터 본문 끝까지 합친 상한. 본문이 멈춰도 이 시간 뒤에는 포기한다. */
    static final long EXCHANGE_TIMEOUT_SECONDS = 20;
    static final long MAX_DURATION_DAYS = 30;
    static final long MAX_DRIFT_DAYS = 730;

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
        counts.put("CODEFORCES", refreshSource("CODEFORCES", "ALGORITHM", present -> parseCodeforces(JSON.readTree(fetcher.get(CODEFORCES)), now, present), now));
        counts.put("CTFTIME", refreshSource("CTFTIME", "CTF", present -> {
            long start = now.getEpochSecond();
            URI uri = URI.create("https://ctftime.org/api/v1/events/?limit=50&start=" + start + "&finish=" + (start + CTF_WINDOW_DAYS * 86400L));
            return parseCtftime(JSON.readTree(fetcher.get(uri)), now, present);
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
        List<Parsed> run(Set<String> present) throws IOException, InterruptedException;
    }

    private int refreshSource(String source, String category, Parse parse, Instant now) {
        try {
            Set<String> present = new HashSet<>();
            List<Parsed> parsed = parse.run(present);
            store(source, category, parsed, present, now);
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
    void store(String source, String category, List<Parsed> parsed, Set<String> present, Instant now) {
        Map<String, ExternalContest> existing = new HashMap<>();
        for (ExternalContest c : repository.findBySource(source)) existing.put(c.getExternalId(), c);
        Set<String> seen = new HashSet<>();
        for (Parsed p : parsed) {
            seen.add(p.externalId());
            ExternalContest row = existing.getOrDefault(p.externalId(), new ExternalContest(source, p.externalId()));
            row.update(p.title(), p.startAt(), p.endAt(), p.url(), category, now);
            repository.save(row);
        }
        // 출처에서 사라진(취소된) 예정 대회는 지운다. 응답에 있었지만 검증에서 걸러진 것은 사라진 게 아니므로 둔다.
        // 이미 시작한 대회는 끝날 때까지 둔다.
        for (ExternalContest old : existing.values()) {
            if (!seen.contains(old.getExternalId()) && !present.contains(old.getExternalId()) && old.getStartAt().isAfter(now)) repository.delete(old);
        }
    }

    static List<Parsed> parseCodeforces(JsonNode doc, Instant now) throws IOException {
        return parseCodeforces(doc, now, new HashSet<>());
    }

    /** present 에는 응답에 있던 모든 id 를 담는다(검증에서 걸러진 것 포함). */
    static List<Parsed> parseCodeforces(JsonNode doc, Instant now, Set<String> present) throws IOException {
        JsonNode result = doc.path("result");
        if (!"OK".equals(doc.path("status").asText()) || !result.isArray()) throw new IOException("Codeforces response has an invalid shape");
        List<Parsed> out = new ArrayList<>();
        for (JsonNode c : result) {
            try {
                long id = c.path("id").asLong(-1);
                if (id >= 1) present.add(Long.toString(id));
                if (!"BEFORE".equals(c.path("phase").asText())) continue;
                long start = c.path("startTimeSeconds").asLong(-1);
                long duration = c.path("durationSeconds").asLong(-1);
                String name = clean(c.path("name").asText(""), 200);
                if (id < 1 || start <= 0 || duration <= 0 || name.isEmpty()) continue;
                Instant startAt = Instant.ofEpochSecond(start);
                if (startAt.isBefore(now) || !withinDrift(startAt, now)) continue;
                out.add(new Parsed(Long.toString(id), name, startAt, capEnd(startAt, startAt.plusSeconds(duration)), "https://codeforces.com/contest/" + id));
            } catch (RuntimeException badItem) {
                // 이상한 항목 하나가 나머지를 막지 않는다.
            }
        }
        return out;
    }

    static List<Parsed> parseCtftime(JsonNode doc, Instant now) throws IOException {
        return parseCtftime(doc, now, new HashSet<>());
    }

    static List<Parsed> parseCtftime(JsonNode doc, Instant now, Set<String> present) throws IOException {
        if (!doc.isArray()) throw new IOException("CTFtime response has an invalid shape");
        List<Parsed> out = new ArrayList<>();
        for (JsonNode e : doc) {
            try {
                long id = e.path("id").asLong(-1);
                if (id >= 1) present.add(Long.toString(id));
                String title = clean(e.path("title").asText(""), 200);
                if (id < 1 || title.isEmpty()) continue;
                Instant start = OffsetDateTime.parse(e.path("start").asText()).toInstant();
                Instant finish = OffsetDateTime.parse(e.path("finish").asText()).toInstant();
                if (!finish.isAfter(start) || finish.isBefore(now) || !withinDrift(start, now) || !withinDrift(finish, now)) continue;
                // 외부 응답의 주소는 CTFtime 이벤트 페이지만 쓴다(주최 측 임의 URL 은 쓰지 않는다).
                out.add(new Parsed(Long.toString(id), title, start, capEnd(start, finish), "https://ctftime.org/event/" + id + "/"));
            } catch (RuntimeException badItem) {
                // 날짜 형식이 틀린 항목 등은 건너뛴다.
            }
        }
        return out;
    }

    /** 지금 기준 ±2년 안의 시각만 믿는다(말도 안 되는 날짜가 달력을 어지럽히지 않게). */
    private static boolean withinDrift(Instant at, Instant now) {
        return at.isAfter(now.minus(Duration.ofDays(MAX_DRIFT_DAYS))) && at.isBefore(now.plus(Duration.ofDays(MAX_DRIFT_DAYS)));
    }

    /** 대회 길이는 최대 30일로 자른다. */
    private static Instant capEnd(Instant start, Instant end) {
        Instant cap = start.plus(Duration.ofDays(MAX_DURATION_DAYS));
        return end.isAfter(cap) ? cap : end;
    }

    private static String clean(String value, int max) {
        String text = value.strip().replaceAll("\\p{Cntrl}", " ");
        return text.length() > max ? text.substring(0, max) : text;
    }

    private static Fetcher httpFetcher() {
        return httpFetcher(EXCHANGE_TIMEOUT_SECONDS);
    }

    /** 테스트에서 짧은 제한으로 본문 멈춤을 확인할 수 있게 시간을 받는다. */
    static Fetcher httpFetcher(long timeoutSeconds) {
        HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5))
                .followRedirects(HttpClient.Redirect.NEVER).build();
        return uri -> {
            HttpRequest request = HttpRequest.newBuilder(uri).timeout(Duration.ofSeconds(timeoutSeconds))
                    // CTFtime 은 기본 클라이언트 이름(curl 등)을 막는다.
                    .header("User-Agent", "COMsClubSite/1.0 (+https://coms.kw.ac.kr)")
                    .header("Accept", "application/json").header("Accept-Encoding", "identity").GET().build();
            // 요청 timeout 은 헤더까지만 덮는다. 본문이 멈추는 경우까지 끝에서 끝까지 같은 시간 안에 끊는다.
            CompletableFuture<HttpResponse<byte[]>> exchange = http.sendAsync(request, info -> new LimitedBody());
            HttpResponse<byte[]> response;
            try {
                response = exchange.get(timeoutSeconds, TimeUnit.SECONDS);
            } catch (TimeoutException | ExecutionException failed) {
                exchange.cancel(true);
                throw new IOException("external contest fetch failed: " + failed.getClass().getSimpleName());
            } catch (InterruptedException interrupted) {
                exchange.cancel(true);
                throw interrupted;
            }
            if (response.statusCode() != 200) throw new IOException("HTTP " + response.statusCode());
            return new String(response.body(), java.nio.charset.StandardCharsets.UTF_8);
        };
    }

    private static final class LimitedBody implements HttpResponse.BodySubscriber<byte[]> {
        private final CompletableFuture<byte[]> result = new CompletableFuture<>();
        private final java.io.ByteArrayOutputStream bytes = new java.io.ByteArrayOutputStream();
        private Flow.Subscription subscription;

        @Override public java.util.concurrent.CompletionStage<byte[]> getBody() { return result; }
        @Override public void onSubscribe(Flow.Subscription subscription) {
            this.subscription = subscription;
            subscription.request(1);
        }
        @Override public void onNext(List<java.nio.ByteBuffer> buffers) {
            for (var buffer : buffers) {
                if (bytes.size() + buffer.remaining() > MAX_BYTES) {
                    subscription.cancel();
                    result.completeExceptionally(new IOException("response too large"));
                    return;
                }
                byte[] chunk = new byte[buffer.remaining()];
                buffer.get(chunk);
                bytes.writeBytes(chunk);
            }
            subscription.request(1);
        }
        @Override public void onError(Throwable failure) { result.completeExceptionally(failure); }
        @Override public void onComplete() { result.complete(bytes.toByteArray()); }
    }
}
