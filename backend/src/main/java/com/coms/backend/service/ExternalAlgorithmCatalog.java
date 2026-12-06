package com.coms.backend.service;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.io.ClassPathResource;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

import java.io.IOException;
import java.io.InputStream;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.Flow;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import java.util.regex.Pattern;

@Service
public class ExternalAlgorithmCatalog {
    private static final Logger LOG = LoggerFactory.getLogger(ExternalAlgorithmCatalog.class);
    private static final URI SOURCE = URI.create("https://codeforces.com/api/problemset.problems?tags=implementation");
    private static final int MAX_BYTES = 2 * 1024 * 1024;
    private static final int MAX_ITEMS = 120;
    private static final Pattern INDEX = Pattern.compile("[A-Z][0-9]?");
    private static final Pattern TAG = Pattern.compile("[a-z0-9 -]{1,40}");
    private static final ObjectMapper JSON = new ObjectMapper();

    private final JdbcClient jdbc;
    private final HttpClient http;
    private final boolean enabled;

    @Autowired
    public ExternalAlgorithmCatalog(JdbcClient jdbc,
                                    @Value("${coms.algorithms.external.enabled:false}") boolean enabled) {
        this(jdbc, enabled, HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(4))
                .followRedirects(HttpClient.Redirect.NEVER).build());
    }

    ExternalAlgorithmCatalog(JdbcClient jdbc, boolean enabled, HttpClient http) {
        this.jdbc = jdbc;
        this.enabled = enabled;
        this.http = http;
    }

    public record Problem(String id, String name, int rating, List<String> tags, String url) {}
    public record Listing(String source, String updatedAt, boolean snapshot, List<Problem> problems) {}

    public Listing listing() {
        var stored = jdbc.sql("SELECT snapshot_json, updated_at FROM external_algorithm_snapshot WHERE id = 1")
                .query((row, ignored) -> new Snapshot(row.getString(1), row.getTimestamp(2).toInstant())).optional();
        if (stored.isPresent()) {
            try {
                return new Listing("Codeforces", stored.get().updatedAt().toString(), false,
                        JSON.readValue(stored.get().json(), JSON.getTypeFactory().constructCollectionType(List.class, Problem.class)));
            } catch (JsonProcessingException invalid) {
                LOG.warn("Stored external algorithm snapshot is unreadable; using packaged sample");
            }
        }
        try (InputStream stream = new ClassPathResource("external-algorithm-snapshot.json").getInputStream()) {
            JsonNode fallback = JSON.readTree(stream);
            return new Listing("Codeforces", null, true, normalize(fallback));
        } catch (IOException missing) {
            throw new IllegalStateException("Packaged external algorithm sample is missing", missing);
        }
    }

    @Scheduled(initialDelayString = "${coms.algorithms.external.initial-delay:PT3M}",
               fixedDelayString = "${coms.algorithms.external.interval:PT12H}")
    public void refreshScheduled() {
        if (!enabled) return;
        try {
            refresh();
        } catch (Exception failed) {
            if (failed instanceof InterruptedException) Thread.currentThread().interrupt();
            LOG.warn("Codeforces problem metadata refresh failed ({})", failed.getClass().getSimpleName());
        }
    }

    void refresh() throws IOException, InterruptedException, ExecutionException, TimeoutException {
        HttpRequest request = HttpRequest.newBuilder(SOURCE).timeout(Duration.ofSeconds(11))
                .header("User-Agent", "KW-COMS-study-catalog/1.0 (+https://coms.kw.ac.kr)")
                .header("Accept", "application/json")
                .header("Accept-Encoding", "identity")
                .GET().build();
        CompletableFuture<HttpResponse<byte[]>> exchange = http.sendAsync(request, info -> new LimitedBody());
        HttpResponse<byte[]> response;
        try {
            response = exchange.get(12, TimeUnit.SECONDS);
        } catch (InterruptedException | ExecutionException | TimeoutException failed) {
            exchange.cancel(true);
            throw failed;
        }
        if (response.statusCode() != 200 || !response.headers().firstValue("content-type").orElse("").contains("json"))
            throw new IOException("Codeforces metadata response is unavailable");
        persist(JSON.readTree(response.body()), Instant.now());
    }

    void persist(JsonNode response, Instant now) throws IOException {
        List<Problem> problems = normalize(response);
        if (problems.size() < 12) throw new IOException("Codeforces metadata response has too few rated problems");
        String data = JSON.writeValueAsString(problems);
        if (jdbc.sql("UPDATE external_algorithm_snapshot SET snapshot_json = :data, updated_at = :now WHERE id = 1")
                .param("data", data).param("now", OffsetDateTime.ofInstant(now, ZoneOffset.UTC)).update() == 1) return;
        try {
            jdbc.sql("INSERT INTO external_algorithm_snapshot(id, snapshot_json, updated_at) VALUES(1, :data, :now)")
                    .param("data", data).param("now", OffsetDateTime.ofInstant(now, ZoneOffset.UTC)).update();
        } catch (DuplicateKeyException concurrentInitialWrite) {
            jdbc.sql("UPDATE external_algorithm_snapshot SET snapshot_json = :data, updated_at = :now WHERE id = 1")
                    .param("data", data).param("now", OffsetDateTime.ofInstant(now, ZoneOffset.UTC)).update();
        }
    }

    static List<Problem> normalize(JsonNode document) throws IOException {
        JsonNode raw = document.isArray() ? document : document.path("result").path("problems");
        if (!raw.isArray() || (!document.isArray() && !"OK".equals(document.path("status").asText())))
            throw new IOException("Codeforces metadata response has an invalid shape");
        List<Problem> accepted = new ArrayList<>();
        Set<String> ids = new HashSet<>();
        int[] perBand = new int[7];
        for (JsonNode item : raw) {
            int contest = item.path("contestId").asInt(-1);
            String index = item.path("index").asText("");
            String name = item.path("name").asText("").strip();
            int rating = item.path("rating").asInt(-1);
            if (contest < 1 || contest > 100_000 || !INDEX.matcher(index).matches()
                    || name.isBlank() || name.length() > 120 || name.chars().anyMatch(Character::isISOControl)
                    || rating < 800 || rating > 3500 || (!document.isArray() && !"PROGRAMMING".equals(item.path("type").asText()))) continue;
            String id = contest + "-" + index;
            int band = Math.min(6, (rating - 800) / 400);
            if (!ids.add(id) || perBand[band] >= 20) continue;
            List<String> tags = new ArrayList<>();
            for (JsonNode tag : item.path("tags")) {
                String value = tag.asText("");
                if (TAG.matcher(value).matches() && tags.size() < 5) tags.add(value);
            }
            accepted.add(new Problem(id, name, rating, tags,
                    "https://codeforces.com/problemset/problem/" + contest + "/" + index));
            perBand[band]++;
            if (accepted.size() == MAX_ITEMS) break;
        }
        return accepted;
    }

    private record Snapshot(String json, Instant updatedAt) {}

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
                    result.completeExceptionally(new IOException("Codeforces metadata response exceeded the size limit"));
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
