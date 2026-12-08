package com.coms.backend.controller;

import com.coms.backend.security.ClientIpResolver;
import com.coms.backend.security.SlidingWindowRateLimiter;
import com.coms.backend.service.CalendarFeedService;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Duration;
import java.util.Map;

/**
 * Calendar subscription feeds. The two .ics endpoints are reachable without cookies (calendar apps
 * cannot log in); the /feed management endpoints need a session.
 */
@RestController
@RequestMapping("/api/calendar")
public class CalendarFeedController {

    private static final MediaType ICS = new MediaType("text", "calendar", StandardCharsets.UTF_8);

    private final CalendarFeedService feeds;
    private final ClientIpResolver clientIpResolver;
    private final SlidingWindowRateLimiter perIp;
    private final SlidingWindowRateLimiter perToken;

    public CalendarFeedController(CalendarFeedService feeds, ClientIpResolver clientIpResolver, Clock clock) {
        this.feeds = feeds;
        this.clientIpResolver = clientIpResolver;
        this.perIp = new SlidingWindowRateLimiter(60, Duration.ofMinutes(1), clock);
        this.perToken = new SlidingWindowRateLimiter(20, Duration.ofMinutes(1), clock);
    }

    @GetMapping("/public.ics")
    public ResponseEntity<String> publicFeed(HttpServletRequest request) {
        if (!perIp.tryAcquire("pub:" + clientIpResolver.resolve(request))) return tooMany();
        return ics(feeds.publicFeed(), false);
    }

    @GetMapping("/feed/{token}.ics")
    public ResponseEntity<String> memberFeed(@PathVariable String token, HttpServletRequest request) {
        if (!perIp.tryAcquire("feed:" + clientIpResolver.resolve(request)) || !perToken.tryAcquire(token)) {
            return tooMany();
        }
        // Unknown, revoked, banned and withdrawn all look the same.
        return feeds.memberFeed(token).map(body -> ics(body, true))
                .orElseGet(() -> ResponseEntity.status(HttpStatus.NOT_FOUND).build());
    }

    @GetMapping("/feed")
    public Map<String, Object> status(Authentication authentication) {
        return Map.of("active", feeds.hasToken(authentication.getName()));
    }

    /** Creates a new address, replacing any earlier one. The token is only ever returned here. */
    @PostMapping("/feed")
    public Map<String, String> rotate(Authentication authentication) {
        return Map.of("token", feeds.rotate(authentication.getName()));
    }

    @DeleteMapping("/feed")
    public ResponseEntity<Void> revoke(Authentication authentication) {
        feeds.revoke(authentication.getName());
        return ResponseEntity.noContent().build();
    }

    private static ResponseEntity<String> ics(String body, boolean personal) {
        CacheControl cache = CacheControl.maxAge(Duration.ofMinutes(5));
        return ResponseEntity.ok().contentType(ICS)
                .cacheControl(personal ? cache.cachePrivate() : cache.cachePublic()).body(body);
    }

    private static ResponseEntity<String> tooMany() {
        return ResponseEntity.status(HttpStatus.TOO_MANY_REQUESTS).header("Retry-After", "60").build();
    }
}
