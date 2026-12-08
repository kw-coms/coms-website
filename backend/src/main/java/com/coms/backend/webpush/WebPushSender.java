package com.coms.backend.webpush;

import com.coms.backend.domain.Member;
import com.coms.backend.domain.WebPushSubscription;
import com.coms.backend.repository.BannedStudentRepository;
import com.coms.backend.repository.MemberRepository;
import com.coms.backend.repository.WebPushSubscriptionRepository;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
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
import java.util.List;
import java.util.Map;

/**
 * Sends standard Web Push messages straight to the browsers' push services, no third-party account.
 * Called from the notification push executor, never from a request thread. Never throws.
 */
@Component
public class WebPushSender {

    private static final Logger log = LoggerFactory.getLogger(WebPushSender.class);
    static final int MAX_CONSECUTIVE_FAILURES = 5;
    private static final int BODY_MAX = 120;
    private static final String DEFAULT_SUBJECT = "https://coms.kw.ac.kr";

    private final WebPushSubscriptionRepository subscriptions;
    private final WebPushKeyService keyService;
    private final MemberRepository members;
    private final BannedStudentRepository banned;
    private final ObjectMapper mapper = new ObjectMapper();
    private final String subject;
    private final HttpClient http = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(5))
            .followRedirects(HttpClient.Redirect.NEVER)
            .build();

    public WebPushSender(WebPushSubscriptionRepository subscriptions, WebPushKeyService keyService,
                         MemberRepository members, BannedStudentRepository banned,
                         @Value("${app.public-base-url:}") String publicBaseUrl) {
        this.subscriptions = subscriptions;
        this.keyService = keyService;
        this.members = members;
        this.banned = banned;
        this.subject = publicBaseUrl != null && publicBaseUrl.trim().startsWith("https://")
                ? publicBaseUrl.trim().replaceAll("/+$", "") : DEFAULT_SUBJECT;
    }

    public void sendToMember(String studentId, String title, String body, Map<String, String> data) {
        try {
            if (studentId == null || studentId.isBlank()) {
                return;
            }
            // Subscriptions hang off the member's primary key; a withdrawn member (or a new one that
            // reuses the 학번) has no row to reach. Banned members stop receiving as well.
            Long memberId = members.findByStudentId(studentId).map(Member::getId).orElse(null);
            if (memberId == null || banned.existsByStudentId(studentId)) {
                return;
            }
            List<WebPushSubscription> targets = subscriptions.findByMemberIdOrderByCreatedAtAsc(memberId);
            if (targets.isEmpty()) {
                return;
            }
            byte[] payload = mapper.writeValueAsBytes(payload(title, body, data));
            WebPushKeyService.Keys keys = keyService.keys();
            for (WebPushSubscription target : targets) {
                sendOne(target, payload, keys);
            }
        } catch (Exception e) {
            log.warn("Web push to {} failed (ignored): {}", studentId, e.toString());
        }
    }

    static Map<String, String> payload(String title, String body, Map<String, String> data) {
        Map<String, String> safe = data == null ? Map.of() : data;
        String trimmed = body == null ? "" : body.length() <= BODY_MAX ? body : body.substring(0, BODY_MAX - 1) + "…";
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
        String id = data.getOrDefault("postId", data.getOrDefault("noticeId", ""));
        return data.getOrDefault("type", "coms") + ":" + id;
    }

    private void sendOne(WebPushSubscription target, byte[] payload, WebPushKeyService.Keys keys) {
        int status;
        try {
            // Rows are validated on the way in, but this is the one place a URL is fetched: check again.
            if (!WebPushEndpointValidator.isAllowed(target.getEndpoint())) {
                subscriptions.delete(target);
                return;
            }
            URI endpoint = URI.create(target.getEndpoint());
            String audience = endpoint.getScheme() + "://" + endpoint.getHost();
            String jwt = WebPushCrypto.vapidJwt(audience, subject, Instant.now().plus(Duration.ofHours(12)).getEpochSecond(), keys.privateKey());
            KeyPair ephemeral = WebPushCrypto.generateKeyPair();
            byte[] salt = new byte[16];
            new java.security.SecureRandom().nextBytes(salt);
            byte[] body = WebPushCrypto.encrypt(payload, WebPushCrypto.unb64(target.getP256dh()),
                    WebPushCrypto.unb64(target.getAuth()), ephemeral, salt);
            HttpRequest request = HttpRequest.newBuilder(endpoint)
                    .timeout(Duration.ofSeconds(10))
                    .header("Authorization", "vapid t=" + jwt + ", k=" + keys.publicKey())
                    .header("TTL", "86400")
                    .header("Urgency", "normal")
                    .header("Content-Encoding", "aes128gcm")
                    .header("Content-Type", "application/octet-stream")
                    .POST(HttpRequest.BodyPublishers.ofByteArray(body))
                    .build();
            status = http.send(request, HttpResponse.BodyHandlers.discarding()).statusCode();
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            return;
        } catch (Exception e) {
            log.warn("Web push delivery error (kept): {}", e.toString());
            status = -1;
        }
        record(target, status);
    }

    /** 2xx resets the failure streak, 404/410 removes the subscription, anything else counts a failure. */
    void record(WebPushSubscription target, int status) {
        if (status >= 200 && status < 300) {
            target.setFailureCount(0);
            target.setLastSuccessAt(LocalDateTime.now());
            subscriptions.save(target);
        } else if (status == 404 || status == 410) {
            subscriptions.delete(target);
        } else {
            target.setFailureCount(target.getFailureCount() + 1);
            if (target.getFailureCount() >= MAX_CONSECUTIVE_FAILURES) {
                subscriptions.delete(target);
                log.info("Dropped a web push subscription after {} consecutive failures (last status {}).", target.getFailureCount(), status);
            } else {
                subscriptions.save(target);
            }
        }
    }
}
