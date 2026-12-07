package com.coms.backend.controller;

import com.coms.backend.dto.EmailUnsubscribeResponse;
import com.coms.backend.dto.MemberExternalInviteRequest;
import com.coms.backend.dto.NotificationPreferencesRequest;
import com.coms.backend.dto.NotificationPreferencesResponse;
import com.coms.backend.dto.NotificationResponse;
import com.coms.backend.dto.NotificationSummaryResponse;
import com.coms.backend.service.NotificationEmailService;
import com.coms.backend.service.NotificationService;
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
import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/notifications")
public class NotificationController {
    private static final Map<String, Boolean> INVITE_ACCEPTED = Map.of("accepted", true);
    private final NotificationService notificationService;
    private final NotificationEmailService notificationEmailService;

    public NotificationController(NotificationService notificationService,
                                  NotificationEmailService notificationEmailService) {
        this.notificationService = notificationService;
        this.notificationEmailService = notificationEmailService;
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
            @RequestHeader(value = HttpHeaders.ACCEPT, required = false) String accept) {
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
    public ResponseEntity<EmailUnsubscribeResponse> emailUnsubscribe(@RequestParam String token) {
        return ResponseEntity.ok(notificationEmailService.unsubscribe(token));
    }
}
