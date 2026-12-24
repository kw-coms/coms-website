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
import org.springframework.web.bind.annotation.RequestParam;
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

    static final int IP_LIMIT_PER_MINUTE = 300;
    static final int TOKEN_LIMIT_PER_MINUTE = 20;

    private final CalendarFeedService feeds;
    private final ClientIpResolver clientIpResolver;
    private final SlidingWindowRateLimiter perIp;
    private final SlidingWindowRateLimiter perToken;

    public CalendarFeedController(CalendarFeedService feeds, ClientIpResolver clientIpResolver, Clock clock) {
        this.feeds = feeds;
        this.clientIpResolver = clientIpResolver;
        // Personal feed: the token is the main limit; the IP limit (per /64) is generous because
        // a campus NAT or a calendar provider's servers share addresses. The public feed has no
        // IP limit: it is the same bytes for everyone and is served from cache headers.
        this.perIp = new SlidingWindowRateLimiter(IP_LIMIT_PER_MINUTE, Duration.ofMinutes(1), clock);
        this.perToken = new SlidingWindowRateLimiter(TOKEN_LIMIT_PER_MINUTE, Duration.ofMinutes(1), clock);
    }

    @GetMapping("/public.ics")
    public ResponseEntity<String> publicFeed(@RequestParam(required = false) String external,
                                             @RequestParam(required = false) String school) {
        return ics(feeds.publicFeed(isExternal(external), withSchool(school)), false);
    }

    @GetMapping("/feed/{token}.ics")
    public ResponseEntity<String> memberFeed(@PathVariable String token, @RequestParam(required = false) String external,
                                             @RequestParam(required = false) String school, HttpServletRequest request) {
        if (!perIp.tryAcquire(ClientIpResolver.bucket(clientIpResolver.resolve(request))) || !perToken.tryAcquire(token)) {
            return tooMany();
        }
        // Unknown, revoked, banned and withdrawn all look the same.
        return feeds.memberFeed(token, isExternal(external), withSchool(school)).map(body -> ics(body, true))
                .orElseGet(() -> ResponseEntity.status(HttpStatus.NOT_FOUND).header("Referrer-Policy", "no-referrer").build());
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

    /** {@code ?external=1}(또는 true)이면 외부 대회를 넣는다. */
    private static boolean isExternal(String value) {
        return "1".equals(value) || "true".equalsIgnoreCase(value);
    }

    /** 학교 일정은 기본으로 넣는다. {@code ?school=0}(또는 false)이면 뺀다. */
    private static boolean withSchool(String value) {
        return !"0".equals(value) && !"false".equalsIgnoreCase(value);
    }

    private static ResponseEntity<String> ics(String body, boolean personal) {
        if (personal) {
            // The URL is the credential: never cache it, and never leak it as a Referer.
            return ResponseEntity.ok().contentType(ICS).cacheControl(CacheControl.noStore())
                    .header("Referrer-Policy", "no-referrer").body(body);
        }
        return ResponseEntity.ok().contentType(ICS)
                .cacheControl(CacheControl.maxAge(Duration.ofMinutes(5)).cachePublic()).body(body);
    }

    private static ResponseEntity<String> tooMany() {
        return ResponseEntity.status(HttpStatus.TOO_MANY_REQUESTS).header("Retry-After", "60").build();
    }
}
