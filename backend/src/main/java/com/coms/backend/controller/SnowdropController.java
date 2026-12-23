package com.coms.backend.controller;

import com.coms.backend.security.SlidingWindowRateLimiter;
import com.coms.backend.service.SnowdropTicketService;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

import java.time.Clock;
import java.time.Duration;

/** Signs members in to the rolling paper under /snowdrop/ (docs/rolling-paper.md). */
@RestController
public class SnowdropController {
    private final SnowdropTicketService tickets;
    private final SlidingWindowRateLimiter perMember;

    public SnowdropController(SnowdropTicketService tickets, Clock clock) {
        this.tickets = tickets;
        // One ticket per page load; each one reads the whole roster.
        this.perMember = new SlidingWindowRateLimiter(30, Duration.ofMinutes(1), clock);
    }

    public record Ticket(String ticket) {}

    @PreAuthorize("hasRole('ASSOCIATE')")
    @PostMapping("/api/snowdrop/ticket")
    public ResponseEntity<Ticket> ticket(Authentication auth) {
        if (!perMember.tryAcquire(auth.getName()))
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, "요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.");
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(new Ticket(tickets.ticketFor(auth.getName())));
    }
}
