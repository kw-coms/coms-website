package com.coms.backend.webpush;

import com.coms.backend.security.JwtAuthenticationFilter;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.Map;

/** Standard Web Push subscription API. Authenticated members only (SecurityConfig: anyRequest). */
@RestController
@RequestMapping("/api/web-push")
public class WebPushController {

    public record Keys(@NotBlank @Size(max = 128) String p256dh, @NotBlank @Size(max = 64) String auth) {
    }

    /** Same shape as the browser's PushSubscription.toJSON(). */
    public record SubscribeRequest(@NotBlank @Size(max = 1024) String endpoint, @NotNull @Valid Keys keys,
                                   Long expectedMemberId) {
    }

    public record UnsubscribeRequest(@NotBlank @Size(max = 1024) String endpoint) {
    }

    private final WebPushKeyService keyService;
    private final WebPushSubscriptionService subscriptionService;

    public WebPushController(WebPushKeyService keyService, WebPushSubscriptionService subscriptionService) {
        this.keyService = keyService;
        this.subscriptionService = subscriptionService;
    }

    @GetMapping("/public-key")
    public Map<String, String> publicKey() {
        return Map.of("publicKey", keyService.keys().publicKey());
    }

    @PostMapping("/subscriptions")
    public ResponseEntity<Void> subscribe(@Valid @RequestBody SubscribeRequest request, Authentication authentication,
                                          HttpServletRequest servletRequest) {
        String family = (String) servletRequest.getAttribute(JwtAuthenticationFilter.SESSION_FAMILY_ATTRIBUTE);
        subscriptionService.subscribe(authentication.getName(), request.expectedMemberId(), family,
                request.endpoint(), request.keys().p256dh(), request.keys().auth());
        return ResponseEntity.noContent().build();
    }

    @DeleteMapping("/subscriptions")
    public ResponseEntity<Void> unsubscribe(@Valid @RequestBody UnsubscribeRequest request, Authentication authentication) {
        subscriptionService.unsubscribe(authentication.getName(), request.endpoint());
        return ResponseEntity.noContent().build();
    }
}
