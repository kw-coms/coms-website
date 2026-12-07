package com.coms.backend.controller;

import com.coms.backend.dto.EmailUnsubscribeResponse;
import com.coms.backend.dto.MemberExternalInviteRequest;
import com.coms.backend.dto.NotificationPreferencesRequest;
import com.coms.backend.dto.NotificationPreferencesResponse;
import com.coms.backend.dto.NotificationResponse;
import com.coms.backend.dto.NotificationSummaryResponse;
import com.coms.backend.security.ClientIpResolver;
import com.coms.backend.security.SlidingWindowRateLimiter;
import com.coms.backend.service.NotificationEmailService;
import com.coms.backend.service.NotificationService;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

import java.net.URI;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Duration;
import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/notifications")
public class NotificationController {
    private static final Map<String, Boolean> INVITE_ACCEPTED = Map.of("accepted", true);
    private final NotificationService notificationService;
    private final NotificationEmailService notificationEmailService;
    private final ClientIpResolver clientIpResolver;
    // ponytail: per-address and generous, because mail providers send one-click POSTs from shared
    // addresses. Tighten or key it differently if one provider address ever hits it.
    private final SlidingWindowRateLimiter unsubscribeLimit;

    public NotificationController(NotificationService notificationService,
                                  NotificationEmailService notificationEmailService,
                                  ClientIpResolver clientIpResolver,
                                  Clock clock) {
        this.notificationService = notificationService;
        this.notificationEmailService = notificationEmailService;
        this.clientIpResolver = clientIpResolver;
        this.unsubscribeLimit = new SlidingWindowRateLimiter(30, Duration.ofMinutes(10), clock);
    }

    @GetMapping
    public ResponseEntity<List<NotificationResponse>> list(Authentication authentication) {
        return ResponseEntity.ok(notificationService.list(authentication.getName()));
    }

    @GetMapping("/summary")
    public ResponseEntity<NotificationSummaryResponse> summary(Authentication authentication) {
        return ResponseEntity.ok(notificationService.summary(authentication.getName()));
    }

    @PatchMapping("/{id}/read")
    public ResponseEntity<NotificationResponse> markRead(Authentication authentication, @PathVariable Long id) {
        return ResponseEntity.ok(notificationService.markRead(authentication.getName(), id));
    }

    @PatchMapping("/read-all")
    public ResponseEntity<Void> markAllRead(Authentication authentication) {
        notificationService.markAllRead(authentication.getName());
        return ResponseEntity.noContent().build();
    }

    @GetMapping("/preferences")
    public ResponseEntity<NotificationPreferencesResponse> getPreferences(Authentication authentication) {
        return ResponseEntity.ok(notificationService.getPreferences(authentication.getName()));
    }

    @PutMapping("/preferences")
    public ResponseEntity<NotificationPreferencesResponse> updatePreferences(Authentication authentication,
                                                                             @Valid @RequestBody NotificationPreferencesRequest request) {
        return ResponseEntity.ok(notificationService.updatePreferences(authentication.getName(), request));
    }

    @PostMapping("/external-invite")
    public ResponseEntity<Map<String, Boolean>> sendExternalInvite(Authentication authentication,
                                                                  @RequestHeader(value = "X-Requested-With", required = false) String requestedWith,
                                                                  @Valid @RequestBody MemberExternalInviteRequest request) {
        if (requestedWith == null || !"XMLHttpRequest".equalsIgnoreCase(requestedWith)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN);
        }
        notificationService.notifyExternalInviteFromMember(authentication.getName(), request);
        return ResponseEntity.ok(INVITE_ACCEPTED);
    }

    /**
     * Public: the signed token in the mail link is the credential. Shows what the link turns off.
     * A browser opening the List-Unsubscribe URL directly (mail apps without one-click POST) is
     * sent to the confirmation page instead of a raw JSON body.
     */
    @GetMapping("/email/unsubscribe")
    public ResponseEntity<EmailUnsubscribeResponse> describeEmailUnsubscribe(
            @RequestParam String token,
            @RequestHeader(value = HttpHeaders.ACCEPT, required = false) String accept,
            HttpServletRequest request) {
        limitUnsubscribe(request);
        if (accept != null && accept.contains(MediaType.TEXT_HTML_VALUE)) {
            return ResponseEntity.status(HttpStatus.FOUND)
                    .location(URI.create("/notifications/unsubscribe?token="
                            + URLEncoder.encode(token, StandardCharsets.UTF_8)))
                    .build();
        }
        return ResponseEntity.ok(notificationEmailService.describeUnsubscribe(token));
    }

    /** Public, idempotent. Also the RFC 8058 one-click target named in the List-Unsubscribe header. */
    @PostMapping("/email/unsubscribe")
    public ResponseEntity<EmailUnsubscribeResponse> emailUnsubscribe(@RequestParam String token,
                                                                     HttpServletRequest request) {
        limitUnsubscribe(request);
        return ResponseEntity.ok(notificationEmailService.unsubscribe(token));
    }

    /** The unsubscribe endpoints need no login, so each client address gets a request budget. */
    private void limitUnsubscribe(HttpServletRequest request) {
        if (!unsubscribeLimit.tryAcquire(ClientIpResolver.bucket(clientIpResolver.resolve(request)))) {
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, "요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.");
        }
    }
}
