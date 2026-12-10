package com.coms.backend.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import java.io.ByteArrayOutputStream;
import java.net.StandardProtocolFamily;
import java.net.UnixDomainSocketAddress;
import java.nio.ByteBuffer;
import java.nio.channels.SocketChannel;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.OptionalInt;
import java.util.concurrent.TimeoutException;

/**
 * How many algorithm problems a member solved on the club judge, asked of the study runner (which keeps those
 * records) over its unix socket. A runner problem never fails a read: the last good count is used, else unknown (never 0).
 */
@Component
public class JudgeSolveClient {
    private static final Logger log = LoggerFactory.getLogger(JudgeSolveClient.class);
    private static final ObjectMapper JSON = new ObjectMapper();
    private static final long FRESH_MS = 10 * 60 * 1000L;
    private static final long TIMEOUT_MS = 1000L;
    private static final long MEMBER_RETRY_MS = 60 * 1000L;
    private static final long DOWN_MS = 30 * 1000L;
    private static final int MAX_ENTRIES = 2000;

    private record Cached(int count, long at) {}
    private record CachedSolves(JsonNode body, long at) {}
    private static final long SOLVES_FRESH_MS = 60 * 1000L;

    private final Path socket;
    private final Map<String, Cached> cache = new LinkedHashMap<>(16, 0.75f, true) {
        @Override protected boolean removeEldestEntry(Map.Entry<String, Cached> eldest) { return size() > MAX_ENTRIES; }
    };
    /** When a member was last refused or unanswered, so a member the runner keeps refusing is not asked on every read. */
    private final Map<String, Long> failures = new LinkedHashMap<>(16, 0.75f, true) {
        @Override protected boolean removeEldestEntry(Map.Entry<String, Long> eldest) { return size() > MAX_ENTRIES; }
    };
    private final Map<String, CachedSolves> solves = new LinkedHashMap<>(16, 0.75f, true) {
        @Override protected boolean removeEldestEntry(Map.Entry<String, CachedSolves> eldest) { return size() > MAX_ENTRIES; }
    };
    private volatile long downUntil;

    public JudgeSolveClient(@Value("${coms.judge.runner-socket:/run/coms-study/run.sock}") String socket) {
        this.socket = Path.of(socket);
    }

    /**
     * The member's solved-problem count: fresh cache, else the runner's answer, else the stale cache. Empty means unknown
     * (no answer and nothing cached), which is not 0. Never throws. It may wait up to a second on the runner, so call it
     * outside any transaction or row lock.
     */
    public OptionalInt solvedCount(String studentId) {
        long now = System.currentTimeMillis();
        Cached cached;
        Long refused;
        synchronized (cache) { cached = cache.get(studentId); refused = failures.get(studentId); }
        if (cached != null && now - cached.at() < FRESH_MS) return OptionalInt.of(cached.count());
        boolean skipped = now < downUntil || refused != null && now - refused < MEMBER_RETRY_MS;
        OptionalInt fetched = skipped ? OptionalInt.empty() : fetch(studentId);
        synchronized (cache) {
            if (fetched.isPresent()) { cache.put(studentId, new Cached(fetched.getAsInt(), now)); failures.remove(studentId); }
            // Only a real refusal about this member starts its 60 s wait: not a skipped read (that would keep pushing the
            // wait out), not a transport failure (the 30 s pause covers it), not an interrupt.
            else if (!skipped && System.currentTimeMillis() >= downUntil && !Thread.currentThread().isInterrupted()) failures.put(studentId, now);
        }
        if (fetched.isPresent()) return fetched;
        return cached == null ? OptionalInt.empty() : OptionalInt.of(cached.count());
    }

    /**
     * Empty when the runner cannot be reached or answers anything but a count. Only an unreachable runner pauses
     * lookups for everyone; a refusal about one member (an odd id, that member's rate limit or deny-list) does not,
     * or one member could hide every member's algorithm rewards. One deadline covers connect, write and read.
     */
    OptionalInt fetch(String studentId) {
        String response = call(studentId);
        return response == null ? OptionalInt.empty() : parse(response);
    }

    /**
     * What the runner answers about one member's practice solves ({"solved":[...],"recent":[...]}), for the profile page,
     * which only has the member's public profile id. Empty when the runner cannot be reached or does not answer 200.
     */
    public java.util.Optional<JsonNode> memberSolves(String viewerStudentId, String ownerStudentId) {
        long now = System.currentTimeMillis();
        CachedSolves cached;
        synchronized (solves) { cached = solves.get(ownerStudentId); }
        if (cached != null && now - cached.at() < SOLVES_FRESH_MS) return java.util.Optional.of(cached.body());
        // The viewer's own key pays the runner's rate limit, never the profile owner's.
        String response = now < downUntil ? null : call(viewerStudentId, ownerStudentId);
        JsonNode body = null;
        if (response != null && response.startsWith("HTTP/1.1 200")) {
            int open = response.indexOf('{'), close = response.lastIndexOf('}');
            if (open >= 0 && close >= open) {
                try {
                    JsonNode parsed = JSON.readTree(response.substring(open, close + 1));
                    if (parsed.has("solved")) body = parsed;
                } catch (Exception e) {
                    body = null;
                }
            }
        }
        if (body != null) synchronized (solves) { solves.put(ownerStudentId, new CachedSolves(body, now)); }
        return java.util.Optional.ofNullable(body != null ? body : cached == null ? null : cached.body());
    }

    /** The raw HTTP answer, or null when none came. */
    private String call(String studentId) {
        return call(studentId, studentId);
    }

    /** {@code client} is who the runner counts the request against; {@code about} is whose solves are asked for. */
    private String call(String client, String about) {
        // The ids go into a header and a body: only what the runner itself accepts as a client key.
        String studentId = client;
        if (client == null || about == null || !client.matches("[A-Za-z0-9_-]{1,64}") || !about.matches("[A-Za-z0-9_-]{1,64}")) return null;
        if (!Files.exists(socket)) { runnerDown(); return null; }
        long deadline = System.nanoTime() + TIMEOUT_MS * 1_000_000L;
        try (SocketChannel channel = SocketChannel.open(StandardProtocolFamily.UNIX)) {
            channel.configureBlocking(false);
            if (!channel.connect(UnixDomainSocketAddress.of(socket))) {
                while (!channel.finishConnect()) pause(deadline);
            }
            byte[] body = JSON.writeValueAsBytes(Map.of("action", "progress-member", "studentId", about));
            String head = "POST /study/api/club HTTP/1.1\r\nHost: runner\r\nX-Runner-Client: " + studentId
                    + "\r\nContent-Type: application/json\r\nContent-Length: " + body.length + "\r\nConnection: close\r\n\r\n";
            ByteBuffer out = ByteBuffer.allocate(head.length() + body.length).put(head.getBytes(StandardCharsets.US_ASCII)).put(body).flip();
            // ponytail: polls the non-blocking channel in 5 ms steps; a selector is not worth it for one 1 s call.
            while (out.hasRemaining()) {
                if (channel.write(out) == 0) pause(deadline);
            }
            ByteArrayOutputStream in = new ByteArrayOutputStream();
            ByteBuffer buffer = ByteBuffer.allocate(8192);
            int read;
            while ((read = channel.read(buffer)) >= 0) {
                if (System.nanoTime() - deadline > 0) throw new TimeoutException("runner timed out");
                if (read == 0) pause(deadline);
                in.write(buffer.array(), 0, buffer.position());
                buffer.clear();
                if (in.size() > 1 << 20) return null;
            }
            return in.toString(StandardCharsets.UTF_8);
        } catch (InterruptedException e) {
            // Not the runner's fault: keep the interrupt for the caller and do not pause lookups.
            Thread.currentThread().interrupt();
            return null;
        } catch (Exception e) {
            log.debug("The judge solve count is unavailable: {}", e.toString());
            runnerDown();
            return null;
        }
    }

    /** A stopped or stuck runner is not asked again for a while, so it does not slow every profile view. */
    private OptionalInt runnerDown() {
        downUntil = System.currentTimeMillis() + DOWN_MS;
        return OptionalInt.empty();
    }

    /** The size of {@code solved} in a 200 response; empty for any other status or body. */
    static OptionalInt parse(String response) {
        if (response == null || !response.startsWith("HTTP/1.1 200")) return OptionalInt.empty();
        int open = response.indexOf('{'), close = response.lastIndexOf('}');
        if (open < 0 || close < open) return OptionalInt.empty();
        try {
            JsonNode solved = JSON.readTree(response.substring(open, close + 1)).get("solved");
            return solved != null && solved.isArray() ? OptionalInt.of(solved.size()) : OptionalInt.empty();
        } catch (Exception e) {
            return OptionalInt.empty();
        }
    }

    private static void pause(long deadline) throws Exception {
        if (System.nanoTime() - deadline > 0) throw new TimeoutException("runner timed out");
        Thread.sleep(5);
    }
}
