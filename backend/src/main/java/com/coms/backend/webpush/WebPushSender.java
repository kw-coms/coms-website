package com.coms.backend.webpush;

import com.coms.backend.domain.Member;
import com.coms.backend.domain.WebPushSubscription;
import com.coms.backend.repository.BannedStudentRepository;
import com.coms.backend.repository.MemberRepository;
import com.coms.backend.repository.RefreshSessionRepository;
import com.coms.backend.repository.WebPushSubscriptionRepository;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.security.KeyPair;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDateTime;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;

/**
 * Sends standard Web Push messages straight to the browsers' push services, no third-party account.
 * Called from the notification push executor, never from a request thread. Never throws.
 */
@Component
public class WebPushSender {

    private static final Logger log = LoggerFactory.getLogger(WebPushSender.class);
    static final int MAX_CONSECUTIVE_FAILURES = 5;
    private static final int BODY_MAX = 120;
    /** One budget for the whole exchange, response body included. */
    static final Duration DELIVERY_DEADLINE = Duration.ofSeconds(10);
    /** A device no push has reached for this long is dead even if the provider never said 410. */
    static final Duration SILENT_LIMIT = Duration.ofDays(30);
    private static final int LOCAL_FAILURE = -1;
    private static final String DEFAULT_SUBJECT = "https://coms.kw.ac.kr";

    private final WebPushSubscriptionRepository subscriptions;
    private final RefreshSessionRepository refreshSessions;
    private final WebPushKeyService keyService;
    private final MemberRepository members;
    private final BannedStudentRepository banned;
    private final ObjectMapper mapper = new ObjectMapper();
    private final String subject;
    private final HttpClient http;

    @Autowired
    public WebPushSender(WebPushSubscriptionRepository subscriptions, RefreshSessionRepository refreshSessions,
                         WebPushKeyService keyService, MemberRepository members, BannedStudentRepository banned,
                         @Value("${app.public-base-url:}") String publicBaseUrl) {
        this(subscriptions, refreshSessions, keyService, members, banned, publicBaseUrl,
                HttpClient.newBuilder()
                        .connectTimeout(Duration.ofSeconds(5))
                        .followRedirects(HttpClient.Redirect.NEVER)
                        .build());
    }

    WebPushSender(WebPushSubscriptionRepository subscriptions, RefreshSessionRepository refreshSessions,
                  WebPushKeyService keyService, MemberRepository members, BannedStudentRepository banned,
                  String publicBaseUrl, HttpClient http) {
        this.subscriptions = subscriptions;
        this.refreshSessions = refreshSessions;
        this.keyService = keyService;
        this.members = members;
        this.banned = banned;
        this.http = http;
        this.subject = publicBaseUrl != null && publicBaseUrl.trim().startsWith("https://")
                ? publicBaseUrl.trim().replaceAll("/+$", "") : DEFAULT_SUBJECT;
    }

    /**
     * @param recipientMemberId the recipient's primary key captured when the notification was
     *                          created. A 학번 can be reused by a later signup; the job must not
     *                          follow it to the new account, so a member that is gone is dropped.
     */
    public void sendToMember(Long recipientMemberId, String title, String body, Map<String, String> data) {
        try {
            if (recipientMemberId == null) {
                return;
            }
            Member member = members.findById(recipientMemberId).orElse(null);
            if (member == null || banned.existsByStudentId(member.getStudentId())) {
                return;
            }
            List<WebPushSubscription> targets = subscriptions.findByMemberIdOrderByCreatedAtAsc(recipientMemberId);
            if (targets.isEmpty()) {
                return;
            }
            byte[] payload = mapper.writeValueAsBytes(payload(title, body, data));
            WebPushKeyService.Keys keys = keyService.keys();
            // All devices are started together and share one deadline, so a slow provider cannot
            // hold the worker for devices x timeout.
            Map<WebPushSubscription, CompletableFuture<HttpResponse<Void>>> inFlight = new LinkedHashMap<>();
            for (WebPushSubscription target : targets) {
                CompletableFuture<HttpResponse<Void>> future = start(target, payload, keys);
                if (future != null) {
                    inFlight.put(target, future);
                }
            }
            long deadline = System.nanoTime() + DELIVERY_DEADLINE.toNanos();
            for (Map.Entry<WebPushSubscription, CompletableFuture<HttpResponse<Void>>> entry : inFlight.entrySet()) {
                record(entry.getKey(), await(entry.getValue(), deadline));
            }
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        } catch (Exception e) {
            log.warn("Web push to member {} failed (ignored): {}", recipientMemberId, e.toString());
        }
    }

    public java.util.Set<String> subscribedStudentIds() {
        return new java.util.HashSet<>(subscriptions.findSubscribedStudentIds());
    }

    public static Map<String, String> payload(String title, String body, Map<String, String> data) {
        Map<String, String> safe = data == null ? Map.of() : data;
        // Counted in code points so a surrogate pair (emoji) is never cut in half.
        String trimmed = body == null ? "" : body.codePointCount(0, body.length()) <= BODY_MAX ? body
                : body.substring(0, body.offsetByCodePoints(0, BODY_MAX - 1)) + "…";
        return Map.of("title", title == null ? "" : title, "body", trimmed, "url", urlFor(safe), "tag", tagFor(safe));
    }

    /** Same-origin path only; falls back to the home page. */
    static String urlFor(Map<String, String> data) {
        String url = data.get("url");
        if (url != null && url.startsWith("/") && !url.startsWith("//") && !url.contains("\\")) {
            return url;
        }
        if (data.get("postId") != null) return "/community/" + data.get("postId");
        if (data.get("noticeId") != null) return "/notices/" + data.get("noticeId");
        return "/";
    }

    private static String tagFor(Map<String, String> data) {
        // An explicit tag wins: a replacement notification must not overwrite a different one of the same kind.
        if (data.get("tag") != null) return data.get("tag");
        String id = data.getOrDefault("postId", data.getOrDefault("noticeId", ""));
        return data.getOrDefault("type", "coms") + ":" + id;
    }

    /** Starts one delivery; null when the row was dropped or could not be built. */
    private CompletableFuture<HttpResponse<Void>> start(WebPushSubscription target, byte[] payload,
                                                        WebPushKeyService.Keys keys) {
        try {
            // The device lives and dies with the login that registered it: a revoked or expired
            // session must not keep receiving this member's notifications.
            if (target.getSessionFamily() != null && !refreshSessions
                    .existsByFamilyAndRevokedAtIsNullAndExpiresAtAfter(target.getSessionFamily(), LocalDateTime.now())) {
                subscriptions.deleteByIdAndMemberId(target.getId(), target.getMemberId());
                return null;
            }
            // Rows are validated on the way in, but this is the one place a URL is fetched: check again.
            if (!WebPushEndpointValidator.isAllowed(target.getEndpoint())) {
                subscriptions.deleteByIdAndMemberId(target.getId(), target.getMemberId());
                return null;
            }
            String normalized = WebPushEndpointValidator.normalize(target.getEndpoint());
            String audience = WebPushEndpointValidator.origin(normalized);
            String jwt = WebPushCrypto.vapidJwt(audience, subject, Instant.now().plus(Duration.ofHours(12)).getEpochSecond(), keys.privateKey());
            KeyPair ephemeral = WebPushCrypto.generateKeyPair();
            byte[] salt = new byte[16];
            new java.security.SecureRandom().nextBytes(salt);
            byte[] body = WebPushCrypto.encrypt(payload, WebPushCrypto.unb64(target.getP256dh()),
                    WebPushCrypto.unb64(target.getAuth()), ephemeral, salt);
            HttpRequest request = HttpRequest.newBuilder(URI.create(normalized))
                    .timeout(DELIVERY_DEADLINE)
                    .header("Authorization", "vapid t=" + jwt + ", k=" + keys.publicKey())
                    .header("TTL", "86400")
                    .header("Urgency", "normal")
                    .header("Content-Encoding", "aes128gcm")
                    .header("Content-Type", "application/octet-stream")
                    .POST(HttpRequest.BodyPublishers.ofByteArray(body))
                    .build();
            return http.sendAsync(request, HttpResponse.BodyHandlers.discarding());
        } catch (Exception e) {
            log.warn("Web push could not be prepared (kept): {}", e.toString());
            record(target, LOCAL_FAILURE);
            return null;
        }
    }

    /** Waits for the whole exchange (status and body) up to the shared deadline, then cancels it. */
    private static int await(CompletableFuture<HttpResponse<Void>> future, long deadlineNanos) throws InterruptedException {
        try {
            long remaining = Math.max(1, deadlineNanos - System.nanoTime());
            return future.get(remaining, TimeUnit.NANOSECONDS).statusCode();
        } catch (InterruptedException e) {
            future.cancel(true);
            throw e;
        } catch (TimeoutException e) {
            future.cancel(true);
            log.warn("Web push delivery timed out (kept)");
            return LOCAL_FAILURE;
        } catch (Exception e) {
            future.cancel(true);
            log.warn("Web push delivery error (kept): {}", e.toString());
            return LOCAL_FAILURE;
        }
    }

    /**
     * 2xx resets the failure streak. 404/410 means the subscription is gone: delete now. Only the
     * statuses that say our request is wrong (400/401/403/413) count toward the failure limit.
     * Throttling (429), provider outages (5xx) and our own timeouts/IO errors say nothing about the
     * subscription and never count; a device that nothing has reached for a month is purged instead.
     * Every write is conditioned on the member the row had when the send began, so a rebind that
     * happened meanwhile is never overwritten or deleted.
     */
    void record(WebPushSubscription target, int status) {
        Long id = target.getId();
        Long memberId = target.getMemberId();
        if (status >= 200 && status < 300) {
            subscriptions.markSuccess(id, memberId, LocalDateTime.now());
        } else if (status == 404 || status == 410) {
            subscriptions.deleteByIdAndMemberId(id, memberId);
        } else if (status == 400 || status == 401 || status == 403 || status == 413) {
            subscriptions.markRejected(id, memberId);
            if (subscriptions.deleteIfRejectedTooOften(id, memberId, MAX_CONSECUTIVE_FAILURES) > 0) {
                log.info("Dropped a web push subscription after {} rejected sends (last status {}).", MAX_CONSECUTIVE_FAILURES, status);
            }
        } else {
            subscriptions.deleteIfSilentSince(id, memberId, LocalDateTime.now().minus(SILENT_LIMIT));
        }
    }
}
